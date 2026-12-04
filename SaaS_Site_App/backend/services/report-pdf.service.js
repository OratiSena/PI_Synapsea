// Use the self-contained bundle so font loading does not depend on the server's module loader.
const pdfmake = require("pdfmake/build/pdfmake");
pdfmake.addVirtualFileSystem(require("pdfmake/build/vfs_fonts"));
pdfmake.setUrlAccessPolicy(() => false);

const periods = new Map([
  ["last_24h", "Últimas 24 horas"],
  ["last_7d", "Últimos 7 dias"],
  ["last_30d", "Últimos 30 dias"]
]);
const dateFormat = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo"
});
const decimalFormat = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 1 });

function formatMetric(value, unit = "") {
  if (typeof value !== "number" && (typeof value !== "string" || !value.trim())) return "Sem dados";
  const number = Number(value);
  return Number.isFinite(number) ? decimalFormat.format(number) + unit : "Sem dados";
}

async function reportPdf(report) {
  const { content, patientName, createdAt, type } = report;
  const metrics = content?.metrics || {};
  const title = report.title || "Relatório educacional";
  const creationDate = createdAt && new Date(createdAt);
  const insights = Array.isArray(content?.educationalInsights)
    ? content.educationalInsights.filter((entry) => typeof entry === "string" && entry.trim())
    : [];
  const metadata = [];
  if (patientName) metadata.push(`Paciente: ${patientName}`);
  if (creationDate && !Number.isNaN(creationDate.getTime())) {
    metadata.push(`Criado em: ${dateFormat.format(creationDate)} (horário de Brasília)`);
  }
  if (periods.has(type)) metadata.push(`Período: ${periods.get(type)}`);

  const body = [
    [{ text: "Indicador", bold: true }, { text: "Valor", bold: true }],
    ["Frequência cardíaca média", formatMetric(metrics.avgBpm, " bpm")],
    ["Saturação de oxigênio média", formatMetric(metrics.avgSpo2, "%")],
    ["Temperatura média", formatMetric(metrics.avgTemperature, " °C")],
    ["Temperatura máxima", formatMetric(metrics.maxTemperature, " °C")],
    ["Total de alertas", formatMetric(metrics.alertsCount)]
  ];

  const pdf = await pdfmake.createPdf({
    pageSize: "A4",
    pageMargins: [44, 42, 44, 48],
    info: { title: "Relatório educacional | Synapsea", author: "Synapsea" },
    defaultStyle: { font: "Roboto", fontSize: 11, color: "#132237", lineHeight: 1.2 },
    styles: {
      heading: { fontSize: 14, bold: true, margin: [0, 16, 0, 6] },
      secondary: { fontSize: 10, color: "#46596d" }
    },
    footer: (page, total) => ({
      text: `Synapsea  ·  ${page} / ${total}`, alignment: "right", margin: [44, 12, 44, 0], style: "secondary"
    }),
    content: [
      { text: "Synapsea", fontSize: 15, bold: true, color: "#007291", margin: [0, 0, 0, 12] },
      { text: title, fontSize: 23, bold: true, margin: [0, 0, 0, 10] },
      { text: metadata.join("\n"), style: "secondary" },
      { text: "Resumo", style: "heading" },
      { text: typeof content?.summary === "string" && content.summary.trim()
        ? content.summary : "Relatório de apoio educacional." },
      { text: "Indicadores", style: "heading" },
      { layout: "lightHorizontalLines", table: { headerRows: 1, widths: ["*", 140], body } },
      ...(insights.length ? [
        { text: "Observações educacionais", style: "heading" },
        { ul: insights }
      ] : []),
      { text: "Relatório educacional. Não substitui avaliação médica profissional.",
        style: "secondary", margin: [0, 20, 0, 0] }
    ]
  }).getBuffer();
  return Buffer.from(pdf);
}

module.exports = { reportPdf };
