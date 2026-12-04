const { createHash } = require("node:crypto");
const db = require("../db");

function authenticateDevice(sensorKind) {
  return async (request, response, next) => {
    const deviceId = request.get("X-Device-Id");
    const token = request.get("X-Device-Token");
    if (!deviceId || deviceId.length > 80 || !token || !/^[a-f0-9]{64}$/.test(token)) {
      return response.status(401).json({ error: "Credenciais do dispositivo exigidas." });
    }
    try {
      const [device] = await db.query(
        `SELECT d.id, da.id AS "assignmentId", da.patient_id AS "patientId", da.group_id AS "groupId",
          da.sensor_kind AS "sensorKind"
         FROM synapsea.devices d
         LEFT JOIN synapsea.device_assignments da ON da.device_id = d.id AND da.active
         WHERE d.id = ? AND d.credential_hash = ?`,
        [deviceId, createHash("sha256").update(token).digest("hex")]
      );
      if (!device) return response.status(401).json({ error: "Credenciais do dispositivo invalidas." });
      if (!device.patientId && !device.groupId) {
        return response.status(403).json({ error: "Dispositivo sem paciente ou grupo vinculado." });
      }
      if (device.sensorKind && device.sensorKind !== sensorKind) {
        return response.status(403).json({ error: "Use a rota de telemetria do tipo desta placa." });
      }
      request.device = device;
      return next();
    } catch (error) { return next(error); }
  };
}

module.exports = { authenticateDevice };
