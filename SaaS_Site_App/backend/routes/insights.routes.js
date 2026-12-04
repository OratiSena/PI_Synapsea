const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { buildReadingScope } = require("../utils/access");
const { generateEducationalInsights } = require("../services/insight.service");

const router = express.Router();

router.get("/latest", authenticateToken, async (request, response, next) => {
  try {
    const vitalScope = buildReadingScope(request, "v");
    const temperatureScope = buildReadingScope(request, "t");
    const alertScope = buildReadingScope(request, "a");
    const [vitals, temperatures, alerts] = await Promise.all([
      db.query(
        `SELECT bpm, spo2, temperature, stress_index AS "stressIndex"
         FROM synapsea.vital_signs v${vitalScope.sql} ORDER BY timestamp DESC LIMIT 1`,
        vitalScope.params
      ),
      db.query(
        `SELECT max_temp AS "maxTemp" FROM synapsea.temperature_readings t${temperatureScope.sql}
         ORDER BY timestamp DESC LIMIT 1`,
        temperatureScope.params
      ),
      db.query(
        `SELECT a.id FROM synapsea.alerts a${alertScope.sql} ORDER BY a.timestamp DESC LIMIT 20`,
        alertScope.params
      )
    ]);
    response.json({
      data: generateEducationalInsights({
        vitals: vitals[0] || null,
        temperature: temperatures[0] || null,
        alerts
      })
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
