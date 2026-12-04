const express = require("express");
const db = require("../db");
const { authenticateToken, requireOperationalRole } = require("../middleware/auth.middleware");
const { buildReadingScope, dataVisibility } = require("../utils/access");
const { isAdminRole } = require("../utils/roles");

const router = express.Router();
const columns = `
  a.id, a.patient_id AS "patientId", a.device_id AS "deviceId", a.group_id AS "groupId",
  a.title, a.description, a.type, a.is_read AS "read",
  a.timestamp, a.created_at AS "createdAt",
  p.name AS "patientName", d.name AS "deviceName"`;

router.get("/", authenticateToken, async (request, response, next) => {
  try {
    const scope = buildReadingScope(request, "a");
    const editable = isAdminRole(request.user.role) ? { sql: "FALSE", params: [] }
      : dataVisibility(request.user, "a", { includeShared: false });
    const byType = request.query.type ? " AND a.type = ?" : "";
    const rows = await db.query(
      `SELECT ${columns}, ${editable.sql} AS "canMarkRead"
       FROM synapsea.alerts a
       LEFT JOIN synapsea.patients p ON p.id = a.patient_id
       LEFT JOIN synapsea.devices d ON d.id = a.device_id
       ${scope.sql}${byType}
       ORDER BY a.timestamp DESC LIMIT 200`,
      [...editable.params, ...scope.params, ...(byType ? [request.query.type] : [])]
    );
    response.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

router.get("/unread-count", authenticateToken, async (request, response, next) => {
  try {
    const scope = buildReadingScope(request, "a");
    const [result] = await db.query(
      `SELECT COUNT(*)::int AS count FROM synapsea.alerts a${scope.sql} AND a.is_read IS NOT TRUE`,
      scope.params
    );
    response.json({ data: result });
  } catch (error) {
    next(error);
  }
});

router.patch("/:id/read", authenticateToken, requireOperationalRole, async (request, response, next) => {
  try {
    const visibility = dataVisibility(request.user, "a", { includeShared: false });
    const result = await db.query(
      `UPDATE synapsea.alerts a SET is_read = TRUE WHERE a.id = ? AND ${visibility.sql}`,
      [request.params.id, ...visibility.params]
    );
    if (!result.affectedRows) return response.status(404).json({ error: "Alerta nao encontrado." });
    const rows = await db.query(
      `SELECT ${columns} FROM synapsea.alerts a
       LEFT JOIN synapsea.patients p ON p.id = a.patient_id
       LEFT JOIN synapsea.devices d ON d.id = a.device_id
       WHERE a.id = ?`,
      [request.params.id]
    );
    response.json({ data: rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
