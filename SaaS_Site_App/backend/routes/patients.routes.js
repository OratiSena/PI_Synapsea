const express = require("express");
const db = require("../db");
const { authenticateToken, requireOperationalRole } = require("../middleware/auth.middleware");
const { patientVisibility, studentOrganizationScope } = require("../utils/access");
const { isAdminRole } = require("../utils/roles");

const router = express.Router();

router.get("/simulations", authenticateToken, async (request, response, next) => {
  const { id, role } = request.user;
  if (role === "user") return response.json({ data: [] });
  const scope = role === "system_admin" ? { sql: "TRUE", params: [] }
    : role === "aluno" ? { sql: studentOrganizationScope("s.organization_id", "?"), params: [id] }
      : { sql: `EXISTS (SELECT 1 FROM synapsea.academic_memberships m
          WHERE m.organization_id = s.organization_id AND m.user_id = ? AND m.role = ?)`, params: [id, role] };
  try {
    const rows = await db.query(
      `SELECT s.id, s.name, s.age, s.observations, s.readings, o.name AS "organizationName"
       FROM synapsea.patient_simulations s JOIN synapsea.organizations o ON o.id = s.organization_id
       WHERE ${scope.sql} ORDER BY o.name, s.name, s.id`, scope.params
    );
    response.json({ data: rows });
  } catch (error) { next(error); }
});

router.get("/", authenticateToken, async (request, response, next) => {
  try {
    if (request.user.role === "user") {
      const { id } = request.user;
      await db.query(
        `INSERT INTO synapsea.patients (id, user_id, name, identifier, is_personal)
         SELECT gen_random_uuid(), u.id, u.name, 'personal-' || u.id, TRUE FROM synapsea.users u
         WHERE u.id = ? AND u.role = 'user' AND NOT EXISTS (
           SELECT 1 FROM synapsea.patients p WHERE p.user_id = u.id AND p.is_personal
         )
         ON CONFLICT (identifier) DO NOTHING`, [id]
      );
      const rows = await db.query(
        `SELECT id, user_id AS "userId", name, status FROM synapsea.patients
         WHERE user_id = ? AND is_personal ORDER BY created_at NULLS LAST, id LIMIT 1`, [id]
      );
      return response.json({ data: rows });
    }
    const visibility = patientVisibility(request.user, "p");
    const conditions = [visibility.sql];
    const params = [...visibility.params];
    if (isAdminRole(request.user.role)) conditions.push("u.role IS DISTINCT FROM 'user'");
    if (isAdminRole(request.user.role) && request.query.userId) {
      conditions.push("p.user_id = ?");
      params.push(request.query.userId);
    }
    if (request.query.name) {
      conditions.push("strpos(lower(p.name), lower(?)) > 0");
      params.push(String(request.query.name).trim().slice(0, 120));
    }
    const emailColumn = request.user.role === "aluno"
      ? "CASE WHEN p.user_id = ? THEN u.email END"
      : "u.email";
    const rows = await db.query(
      `SELECT
        p.id, p.user_id AS "userId", p.name, p.age, p.identifier, p.status,
        p.created_at AS "createdAt", p.updated_at AS "updatedAt",
        ${emailColumn} AS "userEmail", MAX(v.timestamp) AS "lastSession",
        STRING_AGG(DISTINCT d.name, ', ' ORDER BY d.name) AS devices
       FROM synapsea.patients p
       LEFT JOIN synapsea.users u ON u.id = p.user_id
       LEFT JOIN synapsea.vital_signs v ON v.patient_id = p.id
       LEFT JOIN synapsea.device_assignments da ON da.patient_id = p.id AND da.active = TRUE
       LEFT JOIN synapsea.devices d ON d.id = da.device_id
       WHERE ${conditions.join(" AND ")}
       GROUP BY p.id, p.user_id, p.name, p.age, p.identifier, p.status,
         p.created_at, p.updated_at, u.email
       ORDER BY p.name`,
      request.user.role === "aluno" ? [request.user.id, ...params] : params
    );
    response.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

router.post("/", authenticateToken, requireOperationalRole, async (request, response, next) => {
  if (request.user.role === "user") {
    return response.status(403).json({ error: "A conta pessoal já usa seu próprio perfil." });
  }
  const data = request.body || {};
  const userId = request.user.id;
  if (!data.name || typeof data.identifier !== "string" || !data.identifier.trim()
      || data.identifier.trim().toLowerCase().startsWith("personal-")) {
    return response.status(400).json({ error: "Nome e identificacao sao obrigatorios." });
  }
  try {
    const idRows = await db.query("SELECT gen_random_uuid() AS id");
    const id = idRows[0].id;
    await db.query(
      `INSERT INTO synapsea.patients (id, user_id, name, age, identifier, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, userId, data.name, data.age ?? null, data.identifier, data.status ?? "active"]
    );
    const rows = await db.query(
      `SELECT id, user_id AS "userId", name, age, identifier, status,
       created_at AS "createdAt", updated_at AS "updatedAt"
       FROM synapsea.patients WHERE id = ?`,
      [id]
    );
    response.status(201).json({ data: rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
