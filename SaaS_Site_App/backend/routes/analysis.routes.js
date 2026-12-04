const express = require("express");
const db = require("../db");
const { authenticateToken } = require("../middleware/auth.middleware");
const { buildReadingScope, groupVisibility, isUuid } = require("../utils/access");
const { analysisConfig, requestAnalysis } = require("../services/analysis.service");

const router = express.Router();
router.use(authenticateToken);

router.get("/", (_request, response) => {
  const config = analysisConfig();
  response.json({ data: {
    available: Boolean(config),
    measurementsAvailable: Boolean(config?.includeMeasurements)
  } });
});

function validHistory(history) {
  return Array.isArray(history) && history.length <= 4 && history.every((turn) =>
    typeof turn?.question === "string" && turn.question.length <= 1000 &&
    typeof turn.answer === "string" && turn.answer.length <= 4000
  );
}

async function loadContext(user, groupId) {
  // Personal analysis uses ownership even for staff with wider browsing access.
  const viewer = groupId ? user : { id: user.id, role: "user" };
  const request = { user: viewer, query: { groupId } };
  const vitals = buildReadingScope(request, "v");
  const thermal = buildReadingScope(request, "t");
  const [cardiac, temperature] = await Promise.all([
    db.query(
      `SELECT bpm, spo2, floor(extract(epoch FROM (now() - v.timestamp)) / 60)::int AS "minutesAgo"
       FROM synapsea.vital_signs v${vitals.sql}
       AND v.timestamp BETWEEN now() - interval '24 hours' AND now()
       AND (v.bpm IS NOT NULL OR v.spo2 IS NOT NULL)
       ORDER BY v.timestamp DESC, v.id DESC LIMIT 8`, vitals.params
    ),
    db.query(
      `SELECT min_temp AS "minC", avg_temp AS "avgC", max_temp AS "maxC",
         floor(extract(epoch FROM (now() - t.timestamp)) / 60)::int AS "minutesAgo"
       FROM synapsea.temperature_readings t${thermal.sql}
       AND t.timestamp BETWEEN now() - interval '24 hours' AND now()
       AND -20 <= t.min_temp AND t.min_temp <= t.avg_temp AND t.avg_temp <= t.max_temp AND t.max_temp <= 120
       ORDER BY t.timestamp DESC, t.id DESC LIMIT 8`, thermal.params
    )
  ]);
  const number = (value) => value == null ? null : Number(value);
  return {
    scope: groupId ? "group" : "personal",
    windowHours: 24,
    cardiac: cardiac.map(({ bpm, spo2, minutesAgo }) => ({ bpm, spo2: number(spo2), minutesAgo })),
    temperature: temperature.map(({ minC, avgC, maxC, minutesAgo }) =>
      ({ minC: number(minC), avgC: number(avgC), maxC: number(maxC), minutesAgo }))
  };
}

router.post("/", async (request, response, next) => {
  const { question: input, history = [], includeMeasurements = false, groupId } = request.body || {};
  const question = typeof input === "string" ? input.trim() : "";
  if (!question || question.length > 1000 || !validHistory(history)
      || typeof includeMeasurements !== "boolean" || (groupId != null && (!includeMeasurements || !isUuid(groupId)))) {
    return response.status(400).json({ error: "Confira a pergunta e os dados selecionados." });
  }
  const config = analysisConfig();
  if (!config) return response.status(503).json({ error: "O serviço privado de IA ainda não está disponível." });
  if (includeMeasurements && !config.includeMeasurements) {
    return response.status(403).json({ error: "O envio de medições ao serviço de IA está desativado." });
  }
  try {
    if (groupId) {
      const group = groupVisibility(request.user, "g.id");
      const [allowed] = await db.query(
        `SELECT g.id FROM synapsea.class_groups g WHERE g.id = ? AND ${group.sql}`, [groupId, ...group.params]
      );
      if (!allowed) return response.status(403).json({ error: "Este grupo está fora do seu acesso." });
    }
    const context = includeMeasurements ? await loadContext(request.user, groupId) : null;
    if (context && !context.cardiac.length && !context.temperature.length) {
      return response.status(409).json({ error: "Nenhuma medição disponível nas últimas 24 horas para essa seleção." });
    }
    try {
      const turns = history.map(({ question, answer }) => ({ question, answer }));
      const answer = await requestAnalysis(config, { question, history: turns, context });
      response.json({ data: { answer } });
    } catch (error) {
      const timeout = error.name === "TimeoutError" || error.name === "AbortError";
      response.status(timeout ? 504 : 502).json({
        error: timeout ? "A IA demorou para responder. Tente novamente." : "O serviço de IA está indisponível no momento."
      });
    }
  } catch (error) { next(error); }
});

module.exports = router;
