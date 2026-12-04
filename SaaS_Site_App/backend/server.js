require("dotenv").config({ path: require("node:path").join(__dirname, ".env") });
require("./utils/session-token").sessionOptions();

const cors = require("cors");
const express = require("express");
const path = require("path");
const vitalsRoutes = require("./routes/vitals.routes");
const temperatureRoutes = require("./routes/temperature.routes");
const devicesRoutes = require("./routes/devices.routes");
const alertsRoutes = require("./routes/alerts.routes");
const patientsRoutes = require("./routes/patients.routes");
const reportsRoutes = require("./routes/reports.routes");
const systemRoutes = require("./routes/system.routes");
const settingsRoutes = require("./routes/settings.routes");
const authRoutes = require("./routes/auth.routes");
const insightsRoutes = require("./routes/insights.routes");
const analysisRoutes = require("./routes/analysis.routes");
const classesRoutes = require("./routes/classes.routes");
const organizationsRoutes = require("./routes/organizations.routes");
const joinRequestsRoutes = require("./routes/join-requests.routes");
const enrollmentsRoutes = require("./routes/enrollments.routes");
const questionsRoutes = require("./routes/questions.routes");

const app = express();
const port = Number(process.env.PORT) || 3001;
const publicDirectory = path.resolve(__dirname, "../public");

const configuredOrigins = String(process.env.FRONTEND_URL || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);
app.use(cors({ origin: configuredOrigins }));
app.use(express.json({ limit: "1mb" }));
app.use("/api", (_request, response, next) => {
  response.set("Cache-Control", "no-store");
  next();
});

app.get("/api", (_request, response) => {
  response.json({
    data: {
      name: "Synapsea API",
      version: "1.0.0",
      database: "PostgreSQL",
      demoMode: process.env.DEMO_MODE === "true",
      message: "API preparada para receber dados reais do circuito Synapsea."
    }
  });
});

app.use("/api/vitals", vitalsRoutes);
app.use("/api/temperature", temperatureRoutes);
app.use("/api/devices", devicesRoutes);
app.use("/api/alerts", alertsRoutes);
app.use("/api/patients", patientsRoutes);
app.use("/api/reports", reportsRoutes);
app.use("/api/system", systemRoutes);
app.use("/api/settings", settingsRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/insights", insightsRoutes);
app.use("/api/analysis", analysisRoutes);
app.use("/api/classes", classesRoutes);
app.use("/api/organizations", organizationsRoutes);
app.use("/api/join-requests", joinRequestsRoutes);
app.use("/api/enrollments", enrollmentsRoutes);
app.use("/api/questions", questionsRoutes);

app.get("/", (_request, response) => response.sendFile("home.html", { root: publicDirectory }));
app.use(express.static(publicDirectory));

app.use((_request, response) => {
  response.status(404).json({ error: "Endpoint nao encontrado." });
});

app.use((error, _request, response, _next) => {
  console.error("Falha na API:", error?.code || error?.name);
  const duplicateEntry = error?.code === "23505";
  const invalidInput = ["22P02", "22001", "22003", "23503", "23514"].includes(error?.code);
  response.status(error.status || (duplicateEntry ? 409 : invalidInput ? 400 : 500)).json({
    error: duplicateEntry
      ? "Ja existe um registro com um valor unico informado."
      : invalidInput ? "Dados invalidos para esta operacao." : "Nao foi possivel processar a solicitacao."
  });
});

if (require.main === module) {
  app.listen(port, "127.0.0.1", () => {
    console.log(`Synapsea disponivel em http://127.0.0.1:${port}`);
  });
}

module.exports = app;
