const express = require("express");
const db = require("../db");
const { authenticateToken, requireAdmin } = require("../middleware/auth.middleware");
const { isUuid, organizationAdminScope, studentOrganizationScope } = require("../utils/access");
const { isValidEmail } = require("../services/account-email.service");

const router = express.Router();
router.use(authenticateToken);

function adminScope(user) {
  return user.role === "system_admin"
    ? { sql: "TRUE", params: [] }
    : { sql: organizationAdminScope("o.id"), params: [user.id] };
}

function readEmail(input) {
  return typeof input === "string" ? input.trim().toLowerCase() : "";
}

async function findTeacher(query, email) {
  const [teacher] = await query(
    `SELECT id FROM synapsea.users WHERE email = ? AND role = 'professor'
      AND status = 'active' AND NOT email_verification_required FOR UPDATE`, [email]
  );
  return teacher;
}

router.get("/", async (request, response, next) => {
  try {
    const rows = await db.query(
      `SELECT o.id, o.name,
        (viewer.role = 'professor' AND EXISTS (
          SELECT 1 FROM synapsea.organization_teachers ot
          WHERE ot.organization_id = o.id AND ot.teacher_id = viewer.id
        )) AS "canCreateClass",
        (viewer.role = 'system_admin' OR (viewer.role = 'admin' AND ${organizationAdminScope("o.id", "viewer.id")})) AS "canDelete",
        CASE WHEN viewer.role = 'professor' AND EXISTS (
          SELECT 1 FROM synapsea.organization_teachers t WHERE t.organization_id = o.id AND t.teacher_id = viewer.id
        ) THEN COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', u.id, 'name', u.name, 'email', u.email,
            'expiresAt', s.expires_at) ORDER BY u.name, u.id)
          FROM synapsea.organization_students s JOIN synapsea.users u ON u.id = s.student_id
          WHERE s.organization_id = o.id AND s.expires_at > now()
            AND u.role = 'aluno' AND u.status = 'active' AND NOT u.email_verification_required
        ), '[]'::jsonb) ELSE '[]'::jsonb END AS students
       FROM synapsea.organizations o CROSS JOIN (SELECT ?::uuid AS id, ?::text AS role) viewer
       WHERE viewer.role = 'system_admin'
          OR (viewer.role = 'admin' AND ${organizationAdminScope("o.id", "viewer.id")})
          OR (viewer.role = 'professor' AND (
            EXISTS (
              SELECT 1 FROM synapsea.organization_teachers ot
              WHERE ot.organization_id = o.id AND ot.teacher_id = viewer.id
            )
            OR EXISTS (
              SELECT 1 FROM synapsea.classes c JOIN synapsea.class_teachers ct ON ct.class_id = c.id
              WHERE c.organization_id = o.id AND ct.teacher_id = viewer.id
            )
          ))
          OR (viewer.role = 'aluno' AND ${studentOrganizationScope("o.id", "viewer.id")})
       ORDER BY o.name, o.id`,
      [request.user.id, request.user.role]
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.post("/", requireAdmin, async (request, response, next) => {
  if (request.user.role !== "system_admin") {
    return response.status(403).json({ error: "Somente administradores do sistema podem criar organizações." });
  }
  const name = typeof request.body?.name === "string" ? request.body.name.trim() : "";
  const email = readEmail(request.body?.teacherEmail);
  if (!name || name.length > 120) {
    return response.status(400).json({ error: "Informe um nome de organização de até 120 caracteres." });
  }
  if (email && !isValidEmail(email)) return response.status(400).json({ error: "Informe um e-mail de professor válido." });
  try {
    const created = await db.transaction(async (query) => {
      const teacher = email ? await findTeacher(query, email) : null;
      if (email && !teacher) return null;
      const [row] = await query("INSERT INTO synapsea.organizations (name) VALUES (?) RETURNING id, name", [name]);
      if (teacher) {
        await query(
          "INSERT INTO synapsea.organization_teachers (organization_id, teacher_id) VALUES (?, ?)",
          [row.id, teacher.id]
        );
      }
      return row;
    });
    if (!created) return response.status(404).json({ error: "Professor ativo com esse e-mail não encontrado." });
    response.status(201).json({ data: created });
  } catch (error) { next(error); }
});

router.post("/:id/teachers", requireAdmin, async (request, response, next) => {
  const { id } = request.params;
  const email = readEmail(request.body?.email);
  if (!isUuid(id) || !isValidEmail(email)) {
    return response.status(400).json({ error: "Informe uma organização e o e-mail do professor." });
  }
  const scope = adminScope(request.user);
  try {
    const link = await db.transaction(async (query) => {
      const teacher = await findTeacher(query, email);
      if (!teacher) return null;
      const [row] = await query(
        `INSERT INTO synapsea.organization_teachers (organization_id, teacher_id)
         SELECT o.id, ? FROM synapsea.organizations o WHERE o.id = ? AND ${scope.sql}
         ON CONFLICT DO NOTHING RETURNING organization_id`, [teacher.id, id, ...scope.params]
      );
      return row;
    });
    if (!link) return response.status(409).json({ error: "Professor ou organização indisponível, ou vínculo já existente." });
    response.status(201).json({ data: { linked: true } });
  } catch (error) { next(error); }
});

router.delete("/:id", requireAdmin, async (request, response, next) => {
  if (!isUuid(request.params.id)) return response.status(400).json({ error: "Organização inválida." });
  const scope = adminScope(request.user);
  try {
    const result = await db.query(
      `DELETE FROM synapsea.organizations o WHERE o.id = ? AND ${scope.sql}`,
      [request.params.id, ...scope.params]
    );
    if (!result.affectedRows) {
      return response.status(404).json({ error: "Organizacao indisponivel para exclusao por esta conta." });
    }
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

module.exports = router;
