const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { isUuid, organizationAdminScope, studentOrganizationScope } = require("../utils/access");
const { isAdminRole } = require("../utils/roles");
const { isValidEmail } = require("../services/account-email.service");

const router = express.Router();
router.use(authenticateToken);

const targets = new Map([
  ["organization", {
    select: "SELECT id AS organization_id, NULL::uuid AS class_id, NULL::uuid AS group_id FROM synapsea.organizations WHERE id = ?",
    membership: "organization_students", key: "organization_id"
  }],
  ["class", {
    select: "SELECT organization_id, id AS class_id, NULL::uuid AS group_id FROM synapsea.classes WHERE id = ?",
    membership: "class_students", key: "class_id"
  }],
  ["group", {
    select: `SELECT c.organization_id, c.id AS class_id, g.id AS group_id
      FROM synapsea.class_groups g JOIN synapsea.classes c ON c.id = g.class_id WHERE g.id = ?`,
    membership: "group_students", key: "group_id"
  }]
]);

const teacherScope = (teacher = "?") => `(CASE WHEN r.class_id IS NULL THEN EXISTS (
  SELECT 1 FROM synapsea.organization_teachers ot WHERE ot.organization_id = r.organization_id AND ot.teacher_id = ${teacher}
) ELSE EXISTS (
  SELECT 1 FROM synapsea.class_teachers ct WHERE ct.class_id = r.class_id AND ct.teacher_id = ${teacher}
) END)`;

function invitationSenderScope(senderId) {
  return `EXISTS (
    SELECT 1 FROM synapsea.users sender
    WHERE sender.id = ${senderId} AND sender.status = 'active' AND NOT sender.email_verification_required
      AND (
        (sender.role = 'professor' AND ${teacherScope("sender.id")})
        OR (sender.role = 'admin' AND r.class_id IS NULL AND r.group_id IS NULL
          AND ${organizationAdminScope("r.organization_id", "sender.id")})
      )
  )`;
}

function applicantOrganizationScope(organization) {
  return `(u.role = 'user' OR (u.role = 'aluno' AND ${studentOrganizationScope(organization, "u.id")}))`;
}

function approvalScope(user) {
  if (user.role === "system_admin") return { sql: "r.class_id IS NULL", params: [] };
  if (user.role === "admin") {
    return { sql: `r.class_id IS NULL AND ${organizationAdminScope("r.organization_id")}`, params: [user.id] };
  }
  return { sql: teacherScope(), params: [user.id, user.id] };
}

function requireApplicant(request, response, next) {
  if (request.user.role !== "aluno" && request.user.role !== "user") {
    return response.status(403).json({ error: "Disponivel para usuarios e alunos." });
  }
  next();
}

router.get("/directory", requireApplicant, async (request, response, next) => {
  const search = typeof request.query.search === "string" ? request.query.search.trim().slice(0, 120) : "";
  try {
    const rows = await db.query(
      `SELECT o.id, o.name, (enrollment.student_id IS NOT NULL) AS joined, CASE WHEN viewer.role = 'aluno' THEN COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', c.id, 'name', c.name, 'joined', EXISTS (
            SELECT 1 FROM synapsea.class_students m WHERE m.class_id = c.id AND m.student_id = viewer.id
          ), 'groups', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'joined', EXISTS (
              SELECT 1 FROM synapsea.group_students m WHERE m.group_id = g.id AND m.student_id = viewer.id
            )) ORDER BY g.name, g.id)
            FROM synapsea.class_groups g WHERE g.class_id = c.id
          ), '[]'::jsonb)
        ) ORDER BY c.name, c.id)
        FROM synapsea.classes c WHERE c.organization_id = o.id
      ), '[]'::jsonb) ELSE '[]'::jsonb END AS classes
      FROM synapsea.organizations o CROSS JOIN (SELECT ?::uuid AS id, ?::text AS role) viewer
      LEFT JOIN synapsea.organization_students enrollment
        ON enrollment.organization_id = o.id AND enrollment.student_id = viewer.id AND enrollment.expires_at > now()
      WHERE strpos(lower(o.name), lower(?)) > 0
        AND (viewer.role = 'user' OR enrollment.student_id IS NOT NULL)
      ORDER BY o.name, o.id LIMIT 40`,
      [request.user.id, request.user.role, search]
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.get("/", async (request, response, next) => {
  const { id, role } = request.user;
  const reviewer = isAdminRole(role) || role === "professor";
  const scope = reviewer ? approvalScope(request.user) : { sql: "r.student_id = ?", params: [id] };
  const filter = reviewer ? `r.status = 'pending' AND r.invited_by IS NULL AND ${scope.sql}` : scope.sql;
  try {
    const rows = await db.query(
      `SELECT r.id, r.status, (r.invited_by IS NOT NULL) AS "isInvitation",
        inviter.name AS "invitedByName", r.organization_id AS "organizationId",
        o.name AS "organizationName", r.class_id AS "classId", c.name AS "className",
        r.group_id AS "groupId", g.name AS "groupName",
        u.name AS "studentName", u.email AS "studentEmail"
       FROM synapsea.join_requests r
       JOIN synapsea.organizations o ON o.id = r.organization_id
       JOIN synapsea.users u ON u.id = r.student_id
       LEFT JOIN synapsea.users inviter ON inviter.id = r.invited_by
       LEFT JOIN synapsea.classes c ON c.id = r.class_id
       LEFT JOIN synapsea.class_groups g ON g.id = r.group_id
       WHERE ${filter} AND ${applicantOrganizationScope("r.organization_id")}
       ORDER BY r.created_at DESC, r.id DESC`,
      scope.params
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.post("/", requireApplicant, async (request, response, next) => {
  const { scope, targetId } = request.body || {};
  const target = targets.get(scope);
  if (!target || !isUuid(targetId)) {
    return response.status(400).json({ error: "Selecione uma organizacao, turma ou grupo." });
  }
  if (request.user.role === "user" && scope !== "organization") {
    return response.status(403).json({ error: "Solicite primeiro a entrada em uma organizacao." });
  }
  try {
    const [row] = await db.query(
      `WITH target AS (${target.select}), applicant AS (
         SELECT id, role FROM synapsea.users WHERE id = ? AND status = 'active'
           AND NOT email_verification_required FOR UPDATE
       )
       INSERT INTO synapsea.join_requests (student_id, organization_id, class_id, group_id)
       SELECT u.id, x.organization_id, x.class_id, x.group_id FROM target x CROSS JOIN applicant u
       WHERE ${applicantOrganizationScope("x.organization_id")}
         AND (? OR u.role = 'aluno') AND NOT EXISTS (
         SELECT 1 FROM synapsea.${target.membership} member
         WHERE member.${target.key} = x.${target.key} AND member.student_id = u.id
       )
       ON CONFLICT DO NOTHING RETURNING id, status`,
      [targetId, request.user.id, scope === "organization"]
    );
    if (!row) return response.status(409).json({ error: "Este destino esta indisponivel, ja esta vinculado ou tem um pedido pendente." });
    response.status(201).json({ data: row });
  } catch (error) { next(error); }
});

router.post("/invitations", async (request, response, next) => {
  const { scope, targetId, email: input } = request.body || {};
  const { id: senderId, role } = request.user;
  if (role !== "professor" && !(role === "admin" && scope === "organization")) {
    return response.status(403).json({ error: "Sua conta não pode enviar convites para este destino." });
  }
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  const target = targets.get(scope);
  if (!target || !isUuid(targetId) || !isValidEmail(email)) {
    return response.status(400).json({ error: "Informe o e-mail e um destino válido." });
  }
  try {
    const [row] = await db.query(
      `WITH target AS (${target.select}), applicant AS (
         SELECT id, role FROM synapsea.users WHERE email = ? AND status = 'active'
           AND NOT email_verification_required FOR UPDATE
       )
       INSERT INTO synapsea.join_requests (student_id, organization_id, class_id, group_id, invited_by)
       SELECT u.id, r.organization_id, r.class_id, r.group_id, ?
       FROM target r CROSS JOIN applicant u
       WHERE ${applicantOrganizationScope("r.organization_id")}
         AND ${invitationSenderScope("?")}
         AND NOT EXISTS (
           SELECT 1 FROM synapsea.${target.membership} m
           WHERE m.${target.key} = r.${target.key} AND m.student_id = u.id
         )
       ON CONFLICT DO NOTHING RETURNING id, status`,
      [targetId, email, senderId, senderId]
    );
    if (!row) return response.status(409).json({
      error: "Convite indisponível. Confira se o e-mail do cadastro foi confirmado e se já existe vínculo ou pedido pendente."
    });
    response.status(201).json({ data: row });
  } catch (error) { next(error); }
});

router.patch("/:id", async (request, response, next) => {
  const { id: reviewer, role } = request.user;
  const applicant = role === "user" || role === "aluno";
  const status = request.body?.status;
  if (!isUuid(request.params.id) || (status !== "accepted" && status !== "rejected")) {
    return response.status(400).json({ error: "Selecione aceitar ou recusar." });
  }
  const scope = applicant
    ? { sql: "r.student_id = ? AND r.invited_by IS NOT NULL", params: [reviewer] }
    : approvalScope(request.user);
  const decisionScope = applicant ? scope.sql : `r.invited_by IS NULL AND ${scope.sql}`;
  try {
    const decision = await db.transaction(async (query) => {
      const [pending] = await query(
        `SELECT r.student_id FROM synapsea.join_requests r
         WHERE r.id = ? AND r.status = 'pending' AND ${decisionScope}`,
        [request.params.id, ...scope.params]
      );
      if (!pending) return null;
      await query("SELECT id FROM synapsea.users WHERE id = ? FOR UPDATE", [pending.student_id]);
      const [row] = await query(
        `SELECT r.student_id, r.organization_id, r.class_id, r.group_id, r.invited_by, u.role,
          (u.status = 'active' AND NOT u.email_verification_required
            AND ${applicantOrganizationScope("r.organization_id")}
            AND (u.role = 'aluno' OR r.class_id IS NULL OR r.invited_by IS NOT NULL)
            AND (r.invited_by IS NULL OR ${invitationSenderScope("r.invited_by")})) AS eligible
         FROM synapsea.join_requests r JOIN synapsea.users u ON u.id = r.student_id
         WHERE r.id = ? AND r.status = 'pending' AND ${decisionScope} FOR UPDATE OF r`,
        [request.params.id, ...scope.params]
      );
      if (!row) return null;
      if (status === "accepted" && !row.eligible) return { ineligible: true };
      if (status === "accepted") {
        const destination = row.group_id ? "group" : row.class_id ? "class" : "organization";
        for (const [level, target] of targets) {
          if (row[target.key] && (level === "organization" || row.invited_by || level === destination)) {
            await query(
              `INSERT INTO synapsea.${target.membership} (${target.key}, student_id)
               VALUES (?, ?) ON CONFLICT DO NOTHING`, [row[target.key], row.student_id]
            );
          }
        }
        if (row.role === "user") {
          await query("UPDATE synapsea.users SET role = 'aluno' WHERE id = ?", [row.student_id]);
          await query(
            `UPDATE synapsea.join_requests SET status = 'rejected', decided_at = now()
             WHERE student_id = ? AND organization_id <> ? AND status = 'pending'`,
            [row.student_id, row.organization_id]
          );
        }
      }
      const [updated] = await query(
        `UPDATE synapsea.join_requests SET status = ?, decided_by = ?, decided_at = now()
         WHERE id = ? RETURNING id, status`,
        [status, reviewer, request.params.id]
      );
      return { ...updated, role: status === "accepted" ? "aluno" : row.role };
    });
    if (!decision) return response.status(404).json({ error: "Pedido pendente nao encontrado para esta conta." });
    if (decision.ineligible) return response.status(409).json({ error: "A conta do solicitante nao esta habilitada para este vinculo." });
    response.json({ data: decision });
  } catch (error) { next(error); }
});

module.exports = router;
