const express = require("express");
const db = require("../db");
const { authenticateToken, requireProfessor } = require("../middleware/auth.middleware");
const groupDevicesRoutes = require("./group-devices.routes");
const groupPatientsRoutes = require("./group-patients.routes");
const { isUuid, organizationAdminScope, sharedPatientScope, studentOrganizationScope } = require("../utils/access");

const router = express.Router();
router.use(authenticateToken);

router.get("/", async (request, response, next) => {
  const { id, role } = request.user;
  try {
    const rows = await db.query(
      `SELECT c.id, c.name, c.organization_id AS "organizationId",
        CASE WHEN viewer.role IN ('system_admin', 'admin', 'professor') THEN ARRAY(
          SELECT ct.teacher_id FROM synapsea.class_teachers ct WHERE ct.class_id = c.id
        ) ELSE ARRAY[]::uuid[] END AS "teacherIds",
        CASE WHEN viewer.role = 'professor' THEN COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'email',
            CASE WHEN ${studentOrganizationScope("c.organization_id", "u.id")} THEN u.email END)
            ORDER BY u.name, u.id)
          FROM synapsea.users u
          WHERE u.role = 'aluno' AND u.status = 'active' AND NOT u.email_verification_required
            AND (EXISTS (
              SELECT 1 FROM synapsea.class_students cs WHERE cs.class_id = c.id AND cs.student_id = u.id
            ) OR EXISTS (
              SELECT 1 FROM synapsea.class_groups g JOIN synapsea.group_students gs ON gs.group_id = g.id
              WHERE g.class_id = c.id AND gs.student_id = u.id
            ))
        ), '[]'::jsonb) ELSE '[]'::jsonb END AS students,
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id', g.id, 'name', g.name,
            'students', CASE WHEN viewer.role IN ('system_admin', 'admin', 'professor') THEN COALESCE((
              SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'email',
                CASE WHEN viewer.role = 'professor' AND ${studentOrganizationScope("c.organization_id", "u.id")}
                  THEN u.email END) ORDER BY u.name, u.id)
              FROM synapsea.group_students gs JOIN synapsea.users u ON u.id = gs.student_id
              WHERE gs.group_id = g.id
                AND (viewer.role IN ('system_admin', 'admin') OR (u.role = 'aluno' AND u.status = 'active' AND NOT u.email_verification_required))
            ), '[]'::jsonb) ELSE '[]'::jsonb END,
            'shares', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                'canRemove', viewer.role = 'professor' OR (viewer.role = 'aluno' AND p.user_id = viewer.id))
                ORDER BY p.name, p.id)
              FROM synapsea.group_patient_shares shares JOIN synapsea.patients p ON p.id = shares.patient_id
              WHERE shares.group_id = g.id AND ${sharedPatientScope("p", "shares")}
            ), '[]'::jsonb),
            'devices', COALESCE((
              SELECT jsonb_agg(jsonb_build_object(
                'id', d.id, 'name', d.name, 'kind', da.sensor_kind, 'lastSync', d.last_sync,
                'responsible', supervisor.name,
                'canUnlink', viewer.role = 'professor' OR (viewer.role = 'aluno' AND da.assigned_by = viewer.id),
                'latest', CASE WHEN da.sensor_kind = 'cardio' THEN (
                  SELECT jsonb_build_object('timestamp', v.timestamp, 'bpm', v.bpm, 'spo2', v.spo2)
                  FROM synapsea.vital_signs v WHERE v.group_id = g.id AND v.device_id = d.id
                  ORDER BY v.timestamp DESC, v.id DESC LIMIT 1
                ) ELSE (
                  SELECT jsonb_build_object('timestamp', t.timestamp, 'avgTemp', t.avg_temp, 'maxTemp', t.max_temp)
                  FROM synapsea.temperature_readings t WHERE t.group_id = g.id AND t.device_id = d.id
                  ORDER BY t.timestamp DESC, t.id DESC LIMIT 1
                ) END
              ) ORDER BY da.sensor_kind)
              FROM synapsea.device_assignments da JOIN synapsea.devices d ON d.id = da.device_id
              LEFT JOIN synapsea.users supervisor ON supervisor.id = da.assigned_by
              WHERE da.group_id = g.id AND da.active
            ), '[]'::jsonb),
            'retiredDevices', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('id', old.device_id, 'kind', old.sensor_kind) ORDER BY old.device_id)
              FROM (
                SELECT DISTINCT da.device_id, da.sensor_kind
                FROM synapsea.device_assignments da
                WHERE da.group_id = g.id AND NOT da.active AND NOT EXISTS (
                  SELECT 1 FROM synapsea.device_assignments current_link
                  WHERE current_link.device_id = da.device_id AND current_link.group_id = g.id AND current_link.active
                )
              ) old
            ), '[]'::jsonb)
          ) ORDER BY g.name, g.id)
          FROM synapsea.class_groups g
          WHERE g.class_id = c.id AND (viewer.role IN ('system_admin', 'admin', 'professor') OR EXISTS (
            SELECT 1 FROM synapsea.group_students own WHERE own.group_id = g.id AND own.student_id = viewer.id
          ))
        ), '[]'::jsonb) AS groups
       FROM synapsea.classes c CROSS JOIN (SELECT ?::uuid AS id, ?::text AS role) viewer
       WHERE viewer.role = 'system_admin'
          OR (viewer.role = 'admin' AND ${organizationAdminScope("c.organization_id", "viewer.id")})
          OR (viewer.role = 'professor' AND EXISTS (
            SELECT 1 FROM synapsea.class_teachers ct WHERE ct.class_id = c.id AND ct.teacher_id = viewer.id
          ))
          OR (viewer.role = 'aluno' AND ${studentOrganizationScope("c.organization_id", "viewer.id")} AND (EXISTS (
            SELECT 1 FROM synapsea.class_students cs WHERE cs.class_id = c.id AND cs.student_id = viewer.id
          ) OR EXISTS (
            SELECT 1 FROM synapsea.class_groups g JOIN synapsea.group_students gs ON gs.group_id = g.id
            WHERE g.class_id = c.id AND gs.student_id = viewer.id
          )))
       ORDER BY c.name, c.id`,
      [id, role]
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.use("/groups/:groupId/devices", groupDevicesRoutes);
router.use("/groups/:groupId/patients", groupPatientsRoutes);
router.use(requireProfessor);

async function requireTeachingClass(request, response, next) {
  try {
    const [link] = await db.query(
      "SELECT 1 FROM synapsea.class_teachers WHERE class_id = ? AND teacher_id = ?",
      [request.params.classId, request.user.id]
    );
    if (!link) return response.status(403).json({ error: "Turma fora do seu escopo." });
    next();
  } catch (error) { next(error); }
}

function readName(request) {
  const name = typeof request.body?.name === "string" ? request.body.name.trim() : "";
  return name.length && name.length <= 120 ? name : null;
}


router.post("/", async (request, response, next) => {
  const name = readName(request);
  if (!name) return response.status(400).json({ error: "Informe um nome de turma de ate 120 caracteres." });
  const organizationId = request.body?.organizationId;
  if (typeof organizationId !== "string" || !organizationId) {
    return response.status(400).json({ error: "Selecione a organizacao da turma." });
  }
  try {
    const row = await db.transaction(async (query) => {
      const [teacher] = await query(
        "SELECT id FROM synapsea.users WHERE id = ? AND role = 'professor' FOR UPDATE", [request.user.id]
      );
      if (!teacher) return null;
      const [created] = await query(
        `WITH created AS (
        INSERT INTO synapsea.classes (name, organization_id)
        SELECT ?, ot.organization_id FROM synapsea.organization_teachers ot
        WHERE ot.organization_id = ? AND ot.teacher_id = ?
        RETURNING id, name, organization_id
      ), linked AS (
        INSERT INTO synapsea.class_teachers (class_id, teacher_id)
        SELECT id, ? FROM created
      )
        SELECT id, name, organization_id AS "organizationId" FROM created`,
        [name, organizationId, teacher.id, teacher.id]
      );
      return created;
    });
    if (!row) return response.status(403).json({ error: "Organizacao fora do seu escopo." });
    response.status(201).json({ data: row });
  } catch (error) { next(error); }
});

router.post("/:classId/groups", requireTeachingClass, async (request, response, next) => {
  const name = readName(request);
  if (!name) return response.status(400).json({ error: "Informe um nome de grupo de ate 120 caracteres." });
  try {
    const [row] = await db.query(
      'INSERT INTO synapsea.class_groups (class_id, name) VALUES (?, ?) RETURNING id, name, class_id AS "classId"',
      [request.params.classId, name]
    );
    response.status(201).json({ data: row });
  } catch (error) { next(error); }
});

router.patch("/:classId", async (request, response, next) => {
  const { classId } = request.params;
  const name = readName(request);
  if (!isUuid(classId) || !name) return response.status(400).json({ error: "Informe a turma e um nome válido." });
  try {
    const [row] = await db.query(
      `UPDATE synapsea.classes c SET name = ? FROM synapsea.class_teachers t
       WHERE c.id = ? AND t.class_id = c.id AND t.teacher_id = ? RETURNING c.id, c.name`,
      [name, classId, request.user.id]
    );
    if (!row) return response.status(404).json({ error: "Turma indisponível para esta conta." });
    response.json({ data: row });
  } catch (error) { next(error); }
});

router.patch("/groups/:groupId", async (request, response, next) => {
  const { groupId } = request.params;
  const name = readName(request);
  if (!isUuid(groupId) || !name) return response.status(400).json({ error: "Informe o grupo e um nome válido." });
  try {
    const [row] = await db.query(
      `UPDATE synapsea.class_groups g SET name = ? FROM synapsea.class_teachers t
       WHERE g.id = ? AND t.class_id = g.class_id AND t.teacher_id = ? RETURNING g.id, g.name`,
      [name, groupId, request.user.id]
    );
    if (!row) return response.status(404).json({ error: "Grupo indisponível para esta conta." });
    response.json({ data: row });
  } catch (error) { next(error); }
});

router.delete("/:classId", async (request, response, next) => {
  try {
    const result = await db.query(
      `DELETE FROM synapsea.classes c
       USING synapsea.class_teachers t
       WHERE c.id = ? AND t.class_id = c.id AND t.teacher_id = ?`,
      [request.params.classId, request.user.id]
    );
    if (!result.affectedRows) return response.status(404).json({ error: "Turma nao encontrada para esta conta." });
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

router.delete("/groups/:groupId", async (request, response, next) => {
  try {
    const result = await db.query(
      `DELETE FROM synapsea.class_groups g
       USING synapsea.class_teachers t
       WHERE g.id = ? AND t.class_id = g.class_id AND t.teacher_id = ?`,
      [request.params.groupId, request.user.id]
    );
    if (!result.affectedRows) return response.status(404).json({ error: "Grupo nao encontrado para esta conta." });
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

module.exports = router;
