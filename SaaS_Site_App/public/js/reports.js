(function () {
  "use strict";
  let reports = [];

  function downloadReport(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function exportPdf(button) {
    const id = button.dataset.export;
    button.disabled = true;
    button.textContent = "Preparando PDF…";
    try {
      const response = await authFetch(`/api/reports/${encodeURIComponent(id)}/pdf`);
      if (!response.ok || !response.headers.get("Content-Type")?.startsWith("application/pdf")) {
        throw new Error("PDF indisponível.");
      }
      downloadReport(await response.blob(), `synapsea-relatorio-${id}.pdf`);
    } catch (_error) {
      showToast("Não foi possível baixar o PDF. Tente novamente.", "error");
    } finally {
      button.disabled = false;
      button.textContent = "Exportar PDF";
    }
  }

  function metricsHtml(content) {
    const metrics = content?.metrics || {};
    return `<div class="report-metrics">
      <span>BPM médio <strong>${escapeHtml(formatValue(metrics.avgBpm, 1))}</strong></span>
      <span>SpO₂ média <strong>${escapeHtml(formatValue(metrics.avgSpo2, 1))}</strong></span>
      <span>Temperatura média <strong>${escapeHtml(formatValue(metrics.avgTemperature, 1))}</strong></span>
      <span>Alertas <strong>${escapeHtml(metrics.alertsCount ?? "--")}</strong></span>
    </div>`;
  }

  function renderReports() {
    const container = document.getElementById("reports-grid");
    if (!reports.length) return showEmptyState(container, "Nenhum relatório disponível.");
    container.innerHTML = `<div class="reports-grid">${reports.map((report) => `
      <article class="card report-card">
        <span class="report-icon">R</span>
        <h3>${escapeHtml(report.title || "Relatório educacional")}</h3>
        <p>${escapeHtml(report.content?.summary || "Relatório de apoio educacional.")}</p>
        ${metricsHtml(report.content)}
        <div class="report-meta">
          <span>Paciente: ${escapeHtml(report.patientName || report.patientId || "--")}</span>
          <span>Criado em: ${escapeHtml(formatDateTime(report.createdAt))}</span>
        </div>
        <div class="report-actions">
          <button class="btn btn-primary btn-sm" type="button" data-export="${escapeHtml(report.id)}">Exportar PDF</button>
        </div>
      </article>`).join("")}</div>`;
    container.querySelectorAll("[data-export]").forEach((button) => {
      button.addEventListener("click", () => exportPdf(button));
    });
  }

  async function loadReports() {
    const result = await getReports();
    reports = Array.isArray(result) ? result : [];
    renderReports();
  }

  document.addEventListener("DOMContentLoaded", async () => {
    showLoading("reports-grid");
    const result = await getPatients();
    const patients = (Array.isArray(result) ? result : []).filter(
      (patient) => !isAdmin() && patient.userId === getCurrentUser()?.id
    );
    const select = document.getElementById("report-patient");
    select?.closest(".field").classList.toggle("hidden", getCurrentUser()?.role === "user");
    if (select) select.innerHTML = patients.map((patient) =>
      `<option value="${escapeHtml(patient.id)}">${escapeHtml(patient.name)}</option>`
    ).join("");
    loadReports();
    const open = document.getElementById("open-report-modal");
    if (open) {
      open.classList.toggle("hidden", isAdmin());
      open.disabled = !patients.length;
      open.addEventListener("click", () => document.getElementById("report-modal").classList.add("open"));
    }
    document.querySelectorAll("[data-close-report-modal]").forEach((button) => button.addEventListener("click", () => document.getElementById("report-modal").classList.remove("open")));
    document.getElementById("report-form")?.addEventListener("submit", async (event) => {
      event.preventDefault();
      const result = await generateReport(Object.fromEntries(new FormData(event.currentTarget)));
      if (!result) return showToast("Relatório não gerado. Verifique os dados e a API.", "error");
      document.getElementById("report-modal").classList.remove("open");
      showToast("Relatório educacional gerado.");
      loadReports();
    });
  });
})();
