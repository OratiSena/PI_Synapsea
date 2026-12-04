const express = require("express");
const { randomUUID } = require("node:crypto");
const db = require("../db");
const { authenticateDevice } = require("../middleware/device.middleware");
const { authenticateToken } = require("../middleware/auth.middleware");
const { toDateTime } = require("../utils/date");
const { buildReadingScope } = require("../utils/access");
const { buildVitalAlerts } = require("../services/insight.service");

const router = express.Router();
const columns = `
  v.id, v.patient_id AS "patientId", v.device_id AS "deviceId", v.group_id AS "groupId", v.timestamp,
  v.bpm, v.spo2, v.temperature, v.stress_index AS "stressIndex",
  v.respiration, v.hrv, v.pi, v.ppg,
  v.signal_quality AS "signalQuality", v.finger_detected AS "fingerDetected",
  v.status, v.created_at AS "createdAt"`;

router.get("/latest", authenticateToken, async (request, response, next) => {
  try {
    const scope = buildReadingScope(request, "v");
    const rows = await db.query(
      `SELECT ${columns} FROM synapsea.vital_signs v${scope.sql}
       ORDER BY v.timestamp DESC LIMIT 1`,
      scope.params
    );
    response.json({ data: rows[0] || null });
  } catch (error) {
    next(error);
  }
});

router.get("/history", authenticateToken, async (request, response, next) => {
  try {
    const limit = Math.min(Math.max(Math.trunc(Number(request.query.limit)) || 100, 1), 500);
    const scope = buildReadingScope(request, "v");
    const rows = await db.query(
      `SELECT ${columns} FROM synapsea.vital_signs v${scope.sql}
       ORDER BY v.timestamp DESC LIMIT ${limit}`,
      scope.params
    );
    response.json({ data: rows.reverse() });
  } catch (error) {
    next(error);
  }
});

router.post("/", authenticateDevice("cardio"), async (request, response, next) => {
  const data = request.body || {};
  try {
    const id = randomUUID();
    await db.transaction(async (query) => {
      const timestamp = toDateTime(data.timestamp) || toDateTime(new Date());
      await query(
        `INSERT INTO synapsea.vital_signs (
          id, patient_id, device_id, group_id, timestamp, bpm, spo2, temperature,
          stress_index, respiration, hrv, pi, ppg, signal_quality,
          finger_detected, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id, request.device.patientId, request.device.id, request.device.groupId, timestamp,
          data.bpm ?? null, data.spo2 ?? null, data.temperature ?? null,
          data.stressIndex ?? null, data.respiration ?? null, data.hrv ?? null,
          data.pi ?? null, JSON.stringify(data.ppg ?? []),
          data.signalQuality ?? null, data.fingerDetected ?? false,
          data.status ?? "normal"
        ]
      );

      for (const alert of buildVitalAlerts(data)) {
        await query(
          `INSERT INTO synapsea.alerts (
            id, patient_id, device_id, group_id, title, description, type, is_read, timestamp
          ) VALUES (gen_random_uuid(), ?, ?, ?, ?, ?, ?, FALSE, ?)`,
          [
            request.device.patientId, request.device.id, request.device.groupId, alert.title,
            alert.description, alert.type, timestamp
          ]
        );
      }
      await query(
        `UPDATE synapsea.devices SET last_sync = CURRENT_TIMESTAMP, status = 'connected'
         WHERE id = ? AND EXISTS (SELECT 1 FROM synapsea.device_assignments WHERE id = ? AND active)`,
        [request.device.id, request.device.assignmentId]
      );
    });
    const rows = await db.query(`SELECT ${columns} FROM synapsea.vital_signs v WHERE v.id = ?`, [id]);
    response.status(201).json({ data: rows[0] });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
