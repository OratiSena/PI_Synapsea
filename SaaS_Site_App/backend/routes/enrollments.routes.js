const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { isUuid, organizationAdminScope } = require("../utils/access");

const router = express.Router();
router.use(authenticateToken);

function organizationScope(user, organization) {
  if (user.role === "system_admin") return { sql: "TRUE", params: [] };
  if (user.role === "admin") return { sql: organizationAdminScope(organization), params: [user.id] };
  if (user.role === "professor") return {
    sql: `EXISTS (SELECT 1 FROM synapsea.organization_teachers t
      WHERE t.organization_id = ${organization} AND t.teacher_id = ?)`,
    params: [user.id]
  };
  return { sql: "FALSE", params: [] };
}

function renewalScope(user) {
  if (user.role === "admin") return organizationScope(user, "r.organization_id");
  if (user.role === "system_admin") return {
    sql: `NOT EXISTS (
      SELECT 1 FROM synapsea.organization_admins oa
      JOIN synapsea.users admin ON admin.id = oa.admin_id
      WHERE oa.organization_id = r.organization_id
        AND admin.role = 'admin' AND admin.status = 'active' AND NOT admin.email_verification_required
    )`,
    params: []
  };
  return null;
}

const pendingRenewal = `FROM synapsea.enrollment_renewals r
  JOIN synapsea.organization_students m
    ON m.organization_id = r.organization_id AND m.student_id = r.student_id AND m.expires_at = r.period_expires_at
  JOIN synapsea.users u ON u.id = r.student_id
  JOIN synapsea.organizations o ON o.id = r.organization_id
  WHERE r.status = 'pending' AND m.expires_at > now() AND u.role = 'aluno'
    AND u.status = 'active' AND NOT u.email_verification_required`;

router.get("/", async (request, response, next) => {
  const user = request.user;
  try {
    if (user.role === "aluno") {
      const rows = await db.query(
        `SELECT o.id AS "organizationId", o.name AS "organizationName", m.expires_at AS "expiresAt",
          r.status AS "renewalStatus",
          (r.id IS NULL AND m.expires_at <= now() + INTERVAL '15 days') AS "canRequest"
         FROM synapsea.organization_students m
         JOIN synapsea.organizations o ON o.id = m.organization_id
         LEFT JOIN synapsea.enrollment_renewals r ON r.organization_id = m.organization_id
           AND r.student_id = m.student_id AND r.period_expires_at = m.expires_at
         WHERE m.student_id = ? AND m.expires_at > now()
         ORDER BY m.expires_at, o.name`, [user.id]
      );
      return response.json({ data: { enrollments: rows, pendingCount: 0 } });
    }
    const scope = renewalScope(user);
    if (!scope) return response.json({ data: { enrollments: [], pendingCount: 0 } });
    const [result] = await db.query(
      `SELECT count(*)::int AS count ${pendingRenewal} AND ${scope.sql}`, scope.params
    );
    response.json({ data: { enrollments: [], pendingCount: result.count } });
  } catch (error) { next(error); }
});

router.get("/renewals", async (request, response, next) => {
  const scope = renewalScope(request.user);
  if (!scope) return response.status(403).json({ error: "Acesso restrito aos administradores responsáveis." });
  try {
    const rows = await db.query(
      `SELECT r.id, o.name AS "organizationName", u.name AS "studentName", u.email AS "studentEmail",
        m.expires_at AS "expiresAt", r.created_at AS "requestedAt"
       ${pendingRenewal} AND ${scope.sql} ORDER BY m.expires_at, r.created_at, r.id`, scope.params
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.post("/renewals", async (request, response, next) => {
  const { organizationId } = request.body || {};
  const { id, role } = request.user;
  if (role !== "aluno") return response.status(403).json({ error: "Somente alunos podem solicitar renovação." });
  if (!isUuid(organizationId)) return response.status(400).json({ error: "Organização inválida." });
  try {
    const renewal = await db.transaction(async (query) => {
      await query("SELECT id FROM synapsea.users WHERE id = ? FOR UPDATE", [id]);
      const [row] = await query(
        `INSERT INTO synapsea.enrollment_renewals (organization_id, student_id, period_expires_at)
         SELECT m.organization_id, m.student_id, m.expires_at
         FROM synapsea.organization_students m JOIN synapsea.users u ON u.id = m.student_id
         WHERE m.organization_id = ? AND m.student_id = ? AND u.role = 'aluno'
           AND m.expires_at > clock_timestamp() AND m.expires_at <= clock_timestamp() + INTERVAL '15 days'
         ON CONFLICT DO NOTHING RETURNING id, status`, [organizationId, id]
      );
      return row;
    });
    if (!renewal) return response.status(409).json({ error: "A renovação não está disponível para esta matrícula." });
    response.status(201).json({ data: renewal });
  } catch (error) { next(error); }
});

router.patch("/renewals/:id", async (request, response, next) => {
  const { status } = request.body || {};
  const { id } = request.params;
  const user = request.user;
  const scope = renewalScope(user);
  if (!scope) return response.status(403).json({ error: "Acesso restrito aos administradores responsáveis." });
  if (!isUuid(id) || !["accepted", "rejected"].includes(status)) {
    return response.status(400).json({ error: "Escolha aprovar ou recusar a renovação." });
  }
  try {
    const updated = await db.transaction(async (query) => {
      const [record] = await query(
        `SELECT r.student_id ${pendingRenewal} AND r.id = ? AND ${scope.sql}`, [id, ...scope.params]
      );
      if (!record) return null;
      await query("SELECT id FROM synapsea.users WHERE id = ? FOR UPDATE", [record.student_id]);
      const [current] = await query(
        `SELECT r.student_id, r.organization_id ${pendingRenewal} AND r.id = ?
         AND m.expires_at > clock_timestamp() AND ${scope.sql} FOR UPDATE OF r, m`,
        [id, ...scope.params]
      );
      if (!current) return null;
      if (status === "accepted") {
        await query(
          `UPDATE synapsea.organization_students SET expires_at = expires_at + INTERVAL '1 year'
           WHERE organization_id = ? AND student_id = ?`, [current.organization_id, current.student_id]
        );
      }
      const [result] = await query(
        `UPDATE synapsea.enrollment_renewals SET status = ?, decided_at = now(), decided_by = ?
         WHERE id = ? RETURNING id, status`, [status, user.id, id]
      );
      return result;
    });
    if (!updated) return response.status(404).json({ error: "Renovação pendente não encontrada neste escopo." });
    response.json({ data: updated });
  } catch (error) { next(error); }
});

async function removeClassLink(query, user, studentId, targetId, scope) {
  const byGroup = scope === "group";
  const [target] = await query(
    `SELECT c.id AS "classId"
     FROM synapsea.classes c JOIN synapsea.class_teachers t ON t.class_id = c.id
     ${byGroup ? "JOIN synapsea.class_groups g ON g.class_id = c.id" : ""}
     WHERE t.teacher_id = ? AND ${byGroup ? "g.id" : "c.id"} = ?`, [user.id, targetId]
  );
  if (!target) return false;
  const groups = await query(
    `DELETE FROM synapsea.group_students gs USING synapsea.class_groups g
     WHERE gs.group_id = g.id AND gs.student_id = ? AND ${byGroup ? "g.id" : "g.class_id"} = ?`,
    [studentId, targetId]
  );
  const direct = byGroup ? null : await query(
    "DELETE FROM synapsea.class_students WHERE student_id = ? AND class_id = ?", [studentId, target.classId]
  );
  if (!groups.affectedRows && !direct?.affectedRows) return false;
  await query(
    `UPDATE synapsea.join_requests SET status = 'rejected', decided_at = now(), decided_by = ?
     WHERE student_id = ? AND status = 'pending' AND ${byGroup ? "group_id" : "class_id"} = ?`,
    [user.id, studentId, targetId]
  );
  return true;
}

router.post("/remove", async (request, response, next) => {
  const { studentId, scope, targetId } = request.body || {};
  const user = request.user;
  if (!["system_admin", "admin", "professor"].includes(user.role)
      || (scope === "all" && user.role !== "system_admin")
      || (["class", "group"].includes(scope) && user.role !== "professor")) {
    return response.status(403).json({ error: "Sua conta não pode retirar um aluno neste nível." });
  }
  if (!isUuid(studentId) || !["organization", "all", "class", "group"].includes(scope)
      || (scope !== "all" && !isUuid(targetId))) {
    return response.status(400).json({ error: "Selecione o aluno e o vínculo a retirar." });
  }
  try {
    const removed = await db.transaction(async (query) => {
      const [student] = await query("SELECT id FROM synapsea.users WHERE id = ? AND role = 'aluno' FOR UPDATE", [studentId]);
      if (!student) return false;
      if (scope === "class" || scope === "group") return removeClassLink(query, user, studentId, targetId, scope);
      const access = organizationScope(user, "m.organization_id");
      const organizations = await query(
        `SELECT m.organization_id FROM synapsea.organization_students m
         WHERE m.student_id = ? AND ${scope === "all" ? "TRUE" : "m.organization_id = ?"}
           AND ${access.sql} ORDER BY m.organization_id`,
        [studentId, ...(scope === "all" ? [] : [targetId]), ...access.params]
      );
      for (const org of organizations) {
        await query("SELECT synapsea.remove_student_enrollment(?, ?, FALSE)", [studentId, org.organization_id]);
      }
      return organizations.length > 0;
    });
    if (!removed) return response.status(404).json({ error: "Vínculo de aluno não encontrado neste escopo." });
    response.json({ data: { removed: true } });
  } catch (error) { next(error); }
});

async function removeStaffOrganization(query, accountId, organizationId, administratorId) {
  await query(
    `DELETE FROM synapsea.class_teachers link USING synapsea.classes c
     WHERE link.class_id = c.id AND link.teacher_id = ? AND c.organization_id = ?`,
    [accountId, organizationId]
  );
  await query("DELETE FROM synapsea.organization_teachers WHERE teacher_id = ? AND organization_id = ?",
    [accountId, organizationId]);
  await query("DELETE FROM synapsea.organization_admins WHERE admin_id = ? AND organization_id = ?",
    [accountId, organizationId]);
  await query(
    `UPDATE synapsea.join_requests SET status = 'rejected', decided_at = now(), decided_by = ?
     WHERE organization_id = ? AND status = 'pending' AND (student_id = ? OR invited_by = ?)`,
    [administratorId, organizationId, accountId, accountId]
  );
  const [result] = await query("SELECT synapsea.remove_student_enrollment(?, ?, FALSE) AS removed",
    [accountId, organizationId]);
  if (result.removed) return;
  // Clear class-only student links left by older data.
  await query(
    `DELETE FROM synapsea.group_students link USING synapsea.class_groups g, synapsea.classes c
     WHERE link.group_id = g.id AND g.class_id = c.id AND link.student_id = ? AND c.organization_id = ?`,
    [accountId, organizationId]
  );
  await query(
    `DELETE FROM synapsea.class_students link USING synapsea.classes c
     WHERE link.class_id = c.id AND link.student_id = ? AND c.organization_id = ?`,
    [accountId, organizationId]
  );
}

router.post("/remove-staff", async (request, response, next) => {
  if (request.user.role !== "system_admin") {
    return response.status(403).json({ error: "Somente administradores do sistema podem retirar este vínculo." });
  }
  const { accountId, scope, targetId } = request.body || {};
  const all = scope === "all";
  if (!isUuid(accountId) || (!all && (scope !== "organization" || !isUuid(targetId)))) {
    return response.status(400).json({ error: "Selecione a conta e a organização a retirar." });
  }
  try {
    const removed = await db.transaction(async (query) => {
      const [account] = await query(
        `SELECT role FROM synapsea.users WHERE id = ? AND role IN ('admin', 'professor') FOR UPDATE`, [accountId]
      );
      if (!account) return null;
      const organizations = await query(
        `SELECT DISTINCT organization_id FROM synapsea.academic_memberships
         WHERE user_id = ? ${all ? "" : "AND organization_id = ?"} ORDER BY organization_id`,
        all ? [accountId] : [accountId, targetId]
      );
      if (!all && !organizations.length) return null;
      for (const { organization_id: organizationId } of organizations) {
        await removeStaffOrganization(query, accountId, organizationId, request.user.id);
      }
      const [updated] = await query(
        `UPDATE synapsea.users u SET role = CASE
           WHEN EXISTS (SELECT 1 FROM synapsea.academic_memberships m
             WHERE m.user_id = u.id AND m.role = u.role) THEN u.role
           WHEN EXISTS (SELECT 1 FROM synapsea.organization_students s
             WHERE s.student_id = u.id AND s.expires_at > now()) THEN 'aluno'
           ELSE 'user' END,
           session_version = session_version + 1, updated_at = now()
         WHERE u.id = ? RETURNING id, role`, [accountId]
      );
      return updated;
    });
    if (!removed) return response.status(404).json({ error: "Vínculo de professor ou administrador da organização não encontrado." });
    response.json({ data: removed });
  } catch (error) { next(error); }
});

module.exports = router;
