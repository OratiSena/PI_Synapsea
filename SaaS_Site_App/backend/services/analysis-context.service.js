// Monta o resumo das medições que vai para a LLM.
// A LLM nunca recebe linhas cruas do banco nem a matriz térmica: só estatísticas
// calculadas aqui, de dados que o usuário logado tem permissão de ver.

const db = require("../db");
const { buildReadingScope } = require("../utils/access");

const WINDOW_HOURS = 24;
const IN_WINDOW = (alias) => `${alias}.timestamp BETWEEN now() - interval '${WINDOW_HOURS} hours' AND now()`;
const AGE_MINUTES = (alias) => `floor(extract(epoch FROM (now() - ${alias}.timestamp)) / 60)::int`;
// Descarta quadros térmicos inconsistentes (faixa válida -20 a 120 °C, como em temperature.routes).
const VALID_THERMAL = "-20 <= t.min_temp AND t.min_temp <= t.avg_temp AND t.avg_temp <= t.max_temp AND t.max_temp <= 120";

function fmt(value, digits = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits).replace(".", ",") : "sem dado";
}

function describeAge(minutes) {
  const value = Number(minutes);
  if (!Number.isFinite(value)) return "sem data";
  if (value < 1) return "há menos de 1 minuto";
  if (value < 60) return `há ${Math.round(value)} min`;
  if (value < 48 * 60) return `há ${(value / 60).toFixed(1).replace(".", ",")} h`;
  return `há ${Math.round(value / 1440)} dias`;
}

// ---------------------------------------------------------------------------
// ESCOPO DE ACESSO
// Reaproveita as regras de visibilidade do projeto (utils/access.js).
// Pessoal: só leituras de pacientes/dispositivos do próprio usuário, mesmo para
// perfis com acesso de consulta mais amplo. Grupo: a rota já conferiu
// groupVisibility; aqui filtra as leituras gravadas com aquele group_id.
// ---------------------------------------------------------------------------
function readingScope(user, groupId, alias) {
  const viewer = groupId ? user : { id: user.id, role: "user" };
  return buildReadingScope({ user: viewer, query: groupId ? { groupId } : {} }, alias);
}

// ---------------------------------------------------------------------------
// CONSULTAS (janela das últimas 24 h; colunas TIMESTAMPTZ)
// ---------------------------------------------------------------------------
async function loadVitalsSummary(user, groupId) {
  const scope = readingScope(user, groupId, "v");
  const finger = "FILTER (WHERE v.finger_detected)";
  const fingerLastHour = "FILTER (WHERE v.finger_detected AND v.timestamp >= now() - interval '1 hour')";

  const [stats] = await db.query(
    `SELECT
       count(*)::int AS total,
       count(*) ${finger}::int AS "withFinger",
       min(v.bpm) ${finger} AS "bpmMin",
       max(v.bpm) ${finger} AS "bpmMax",
       avg(v.bpm) ${finger} AS "bpmAvg",
       min(v.spo2) ${finger} AS "spo2Min",
       max(v.spo2) ${finger} AS "spo2Max",
       avg(v.spo2) ${finger} AS "spo2Avg",
       avg(v.bpm) ${fingerLastHour} AS "bpmAvgLastHour",
       avg(v.spo2) ${fingerLastHour} AS "spo2AvgLastHour"
     FROM synapsea.vital_signs v${scope.sql} AND ${IN_WINDOW("v")}`,
    scope.params
  );

  const [latest] = await db.query(
    `SELECT v.bpm, v.spo2, v.signal_quality AS "signalQuality", v.finger_detected AS "fingerDetected",
            ${AGE_MINUTES("v")} AS "ageMinutes"
     FROM synapsea.vital_signs v${scope.sql} AND v.timestamp <= now()
     ORDER BY v.timestamp DESC, v.id DESC LIMIT 1`,
    scope.params
  );

  return { stats: stats || { total: 0 }, latest: latest || null };
}

async function loadThermalSummary(user, groupId) {
  const scope = readingScope(user, groupId, "t");
  const [stats] = await db.query(
    `SELECT count(*)::int AS total, min(t.min_temp) AS "minTemp", max(t.max_temp) AS "maxTemp", avg(t.avg_temp) AS "avgTemp"
     FROM synapsea.temperature_readings t${scope.sql} AND ${IN_WINDOW("t")} AND ${VALID_THERMAL}`,
    scope.params
  );
  const [latest] = await db.query(
    `SELECT t.min_temp AS "minTemp", t.max_temp AS "maxTemp", t.avg_temp AS "avgTemp",
            ${AGE_MINUTES("t")} AS "ageMinutes"
     FROM synapsea.temperature_readings t${scope.sql} AND t.timestamp <= now() AND ${VALID_THERMAL}
     ORDER BY t.timestamp DESC, t.id DESC LIMIT 1`,
    scope.params
  );
  return { stats: stats || { total: 0 }, latest: latest || null };
}

// ---------------------------------------------------------------------------
// TEXTO ENVIADO À LLM
// ---------------------------------------------------------------------------
function formatContext({ vitals, thermal, scopeLabel }) {
  const lines = [`Origem: ${scopeLabel}. Janela: últimas ${WINDOW_HOURS} h.`];

  const vs = vitals.stats;
  const vl = vitals.latest;
  lines.push("", "[Oximetria — frequência cardíaca e SpO2 estimadas pelo sensor do protótipo]");
  if (!Number(vs.total)) {
    lines.push(vl
      ? `Nenhuma leitura nas últimas ${WINDOW_HOURS} h. Última leitura existente: ${describeAge(vl.ageMinutes)}.`
      : "Nenhuma leitura de oximetria registrada.");
  } else {
    lines.push(
      `Leituras: ${vs.total} (com dedo detectado: ${Number(vs.withFinger) || 0}).`,
      `FC (bpm): mín ${fmt(vs.bpmMin)} | média ${fmt(vs.bpmAvg)} | máx ${fmt(vs.bpmMax)} | média na última hora ${fmt(vs.bpmAvgLastHour)}.`,
      `SpO2 (%): mín ${fmt(vs.spo2Min)} | média ${fmt(vs.spo2Avg, 1)} | máx ${fmt(vs.spo2Max)} | média na última hora ${fmt(vs.spo2AvgLastHour, 1)}.`
    );
    if (vl && vl.fingerDetected) {
      lines.push(
        `Última leitura (${describeAge(vl.ageMinutes)}): FC ${fmt(vl.bpm)} bpm, SpO2 ${fmt(vl.spo2)}%, ` +
        `qualidade do sinal: ${vl.signalQuality || "não informada"}.`
      );
    } else if (vl) {
      lines.push(`Última leitura (${describeAge(vl.ageMinutes)}): dedo NÃO detectado; valores dessa leitura descartados.`);
    }
  }

  const ts = thermal.stats;
  const tl = thermal.latest;
  lines.push("", "[Câmera térmica — temperatura de SUPERFÍCIE em °C, não é temperatura corporal central]");
  if (!Number(ts.total)) {
    lines.push(tl
      ? `Nenhum quadro térmico nas últimas ${WINDOW_HOURS} h. Último quadro: ${describeAge(tl.ageMinutes)}.`
      : "Nenhum quadro térmico registrado.");
  } else {
    lines.push(
      `Quadros: ${ts.total}. Mínima ${fmt(ts.minTemp, 1)} | média ${fmt(ts.avgTemp, 1)} | máxima ${fmt(ts.maxTemp, 1)}.`
    );
    if (tl) {
      lines.push(
        `Último quadro (${describeAge(tl.ageMinutes)}): mín ${fmt(tl.minTemp, 1)}, média ${fmt(tl.avgTemp, 1)}, máx ${fmt(tl.maxTemp, 1)}.`
      );
    }
  }
  return lines.join("\n");
}

async function buildMeasurementContext({ user, groupId }) {
  const [vitals, thermal] = await Promise.all([
    loadVitalsSummary(user, groupId),
    loadThermalSummary(user, groupId)
  ]);
  return formatContext({
    vitals,
    thermal,
    scopeLabel: groupId ? "medições agregadas de um grupo" : "medições do próprio usuário"
  });
}

module.exports = { buildMeasurementContext, formatContext, describeAge };
