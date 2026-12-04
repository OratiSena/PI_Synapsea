const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { dataVisibility, groupVisibility, organizationAdminScope } = require("../utils/access");
const { isAdminRole } = require("../utils/roles");

const router = express.Router();
const columns = `
  d.id, d.name, d.type, d.status, d.last_sync AS "lastSync", d.metadata,
  d.created_at AS "createdAt", d.updated_at AS "updatedAt",
  da.id AS "assignmentId", da.user_id AS "userId", da.patient_id AS "patientId", da.group_id AS "groupId",
  d.sensor_kind AS kind, o.name AS "organizationName", g.name AS "groupName", c.name AS "className",
  u.name AS "userName", p.name AS "patientName"`;

router.get("/assignments", authenticateToken, async (request, response, next) => {
  try {
    const admin = isAdminRole(request.user.role);
    const visibility = admin
      ? groupVisibility(request.user, "da.group_id")
      : dataVisibility(request.user, "da");
    const where = admin
      ? visibility.sql
      : `(da.user_id = ? OR (da.active AND ${visibility.sql}))`;
    const params = admin ? visibility.params : [request.user.id, ...visibility.params];
    const rows = await db.query(
      `SELECT da.id, da.device_id AS "deviceId", da.user_id AS "userId",
        da.patient_id AS "patientId", da.assigned_by AS "assignedBy",
        da.active, da.created_at AS "createdAt", d.name AS "deviceName",
        u.name AS "userName", p.name AS "patientName"
       FROM synapsea.device_assignments da
       JOIN synapsea.devices d ON d.id = da.device_id
       LEFT JOIN synapsea.users u ON u.id = da.user_id
       LEFT JOIN synapsea.patients p ON p.id = da.patient_id
       WHERE (${where}) AND NOT EXISTS (
         SELECT 1 FROM synapsea.patients personal WHERE personal.id = da.patient_id
           AND personal.is_personal AND personal.user_id <> ?
       )
       ORDER BY da.created_at DESC`,
      [...params, request.user.id]
    );
    response.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

router.get("/", authenticateToken, async (request, response, next) => {
  try {
    if (request.user.demonstrationDeviceId) {
      const visibility = dataVisibility(request.user, "da");
      const rows = await db.query(
        `SELECT d.id, d.name, d.type, d.status, d.last_sync AS "lastSync", d.sensor_kind AS kind
         FROM synapsea.devices d
         JOIN synapsea.device_assignments da ON da.device_id = d.id AND da.active
         WHERE d.id = ? AND d.sensor_kind = 'thermal' AND da.patient_id IS NULL AND ${visibility.sql}`,
        [request.user.demonstrationDeviceId, ...visibility.params]
      );
      return response.json({ data: rows });
    }
    const visibility = request.user.role === "admin"
      ? { sql: organizationAdminScope("d.organization_id"), params: [request.user.id] }
      : dataVisibility(request.user, "da");
    const rows = await db.query(
      `SELECT ${columns}
       FROM synapsea.devices d
       LEFT JOIN synapsea.device_assignments da ON da.device_id = d.id AND da.active = TRUE
       LEFT JOIN synapsea.users u ON u.id = da.user_id
       LEFT JOIN synapsea.patients p ON p.id = da.patient_id
       LEFT JOIN synapsea.class_groups g ON g.id = da.group_id
       LEFT JOIN synapsea.classes c ON c.id = g.class_id
       LEFT JOIN synapsea.organizations o ON o.id = d.organization_id
       WHERE ${visibility.sql}
       ORDER BY d.name`,
      visibility.params
    );
    response.json({ data: rows });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
