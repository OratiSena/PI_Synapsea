(function () {
  "use strict";

  const levels = {
    critical: { label: "Crítico", filter: "critical" },
    warning: { label: "Aviso", filter: "warning" },
    info: { label: "Informativo", filter: "info" },
    success: { label: "Informativo", filter: "info" }
  };
  const dateFormat = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" });
  const timeFormat = new Intl.DateTimeFormat("pt-BR", { timeStyle: "short" });

  function levelFor(alert) {
    return Object.hasOwn(levels, alert.type) ? levels[alert.type] : levels.info;
  }

  function formatAlertTime(timestamp) {
    if (!timestamp) return "—";
    const date = new Date(timestamp);
    if (Number.isNaN(date.getTime())) return "—";
    const today = new Date();
    if (date.toDateString() === today.toDateString()) return `Hoje, ${timeFormat.format(date)}`;
    return dateFormat.format(date);
  }

  document.addEventListener("DOMContentLoaded", async () => {
    const container = document.getElementById("alerts-list");
    const filters = [...document.querySelectorAll(".alerts-filters button")];
    const expanded = new Set();
    let currentFilter = "all";
    let alerts = [];

    function render() {
      const shown = currentFilter === "all" ? alerts : alerts.filter((alert) => levelFor(alert).filter === currentFilter);
      if (!shown.length) {
        const message = currentFilter === "all" ? "Nenhum alerta recebido até o momento." : "Nenhum alerta neste nível.";
        showEmptyState(container, message);
        return;
      }
      container.innerHTML = `<div class="alerts-table-wrap"><table class="alerts-table" aria-label="Alertas recebidos">
        <colgroup><col class="alerts-level-col"><col><col class="alerts-device-col"><col class="alerts-time-col"><col class="alerts-action-col"></colgroup>
        <thead><tr><th scope="col">Nível</th><th scope="col">Evento</th><th scope="col">Dispositivo</th><th scope="col">Horário</th><th scope="col"><span class="alerts-visually-hidden">Detalhes</span></th></tr></thead>
        <tbody>${shown.map((alert, index) => {
          const level = levelFor(alert);
          const title = escapeHtml(alert.title || "Alerta");
          const device = escapeHtml(formatSensorModel(alert.deviceName) || alert.deviceId || "—");
          const date = escapeHtml(formatAlertTime(alert.timestamp));
          const open = expanded.has(String(alert.id));
          return `
            <tr class="alerts-summary ${alert.read ? "" : "alert-unread"}" data-index="${index}">
              <td><span class="alerts-level level-${level.filter}">${level.label}</span></td>
              <td class="alerts-event">${title}</td>
              <td class="alerts-device">${device}</td>
              <td class="alerts-time">${date}</td>
              <td><button type="button" class="alerts-expand" aria-label="Detalhes de ${title}" aria-expanded="${open}" aria-controls="alert-details-${index}"><span aria-hidden="true"></span></button></td>
            </tr>
            <tr class="alerts-details" id="alert-details-${index}" ${open ? "" : "hidden"}><td colspan="5">
              <p>${escapeHtml(alert.description || "Sem descrição.")}</p>
              <div class="alerts-details-meta">
                <span class="alerts-detail-device">Dispositivo <strong>${device}</strong></span>
                ${alert.patientName ? `<span>Paciente <strong>${escapeHtml(alert.patientName)}</strong></span>` : ""}
                <span>${alert.read ? "Lido" : "Não lido"}</span>
              </div>
              ${!alert.read && alert.canMarkRead !== false ? '<button class="btn btn-sm" type="button" data-mark-read>Marcar como lido</button>' : ""}
            </td></tr>`;
        }).join("")}</tbody>
      </table></div>`;

      container.querySelectorAll(".alerts-summary").forEach((row) => {
        const alert = shown[Number(row.dataset.index)];
        const id = String(alert.id);
        const toggle = row.querySelector(".alerts-expand");
        const details = row.nextElementSibling;
        row.addEventListener("click", () => {
          const open = details.hidden;
          details.hidden = !open;
          toggle.setAttribute("aria-expanded", String(open));
          if (open) expanded.add(id);
          else expanded.delete(id);
        });
        details.querySelector("[data-mark-read]")?.addEventListener("click", async (event) => {
          const button = event.currentTarget;
          button.disabled = true;
          const result = await updateAlertReadStatus(id);
          if (!result) {
            button.disabled = false;
            showToast("Não foi possível marcar o alerta como lido.", "error");
            return;
          }
          alert.read = true;
          window.dispatchEvent(new Event("synapsea:alerts-changed"));
          if (!row.isConnected) {
            render();
            return;
          }
          row.classList.remove("alert-unread");
          details.querySelector(".alerts-details-meta span:last-child").textContent = "Lido";
          button.remove();
          toggle.focus();
        });
      });
    }

    showLoading(container);
    const result = await getAlerts("", null);
    container.setAttribute("aria-busy", "false");
    if (!Array.isArray(result)) {
      showEmptyState(container, "Não foi possível carregar os alertas. Recarregue a página para tentar novamente.");
      return;
    }
    alerts = result;
    const counts = { all: alerts.length, critical: 0, warning: 0, info: 0 };
    alerts.forEach((alert) => counts[levelFor(alert).filter]++);
    filters.forEach((button) => {
      button.disabled = false;
      button.querySelector("span").textContent = counts[button.dataset.filter];
      button.addEventListener("click", () => {
        currentFilter = button.dataset.filter;
        filters.forEach((item) => item.setAttribute("aria-pressed", String(item === button)));
        render();
      });
    });
    render();
  });
})();
