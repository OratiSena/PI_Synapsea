(function () {
  "use strict";

  function renderMetadata(metadata) {
    if (!metadata || typeof metadata !== "object" || !Object.keys(metadata).length) {
      return '<div class="metadata-row"><span>Metadados</span><strong>Não informados</strong></div>';
    }
    return Object.entries(metadata).slice(0, 5).map(([key, value]) => `
      <div class="metadata-row"><span>${escapeHtml(key)}</span><strong>${escapeHtml(typeof value === "object" ? JSON.stringify(value) : value)}</strong></div>`).join("");
  }

  function renderDevices(devices) {
    const container = document.getElementById("devices-grid");
    if (!devices.length) return showEmptyState(container, "Nenhum dispositivo disponível para este usuário.");
    container.innerHTML = `<div class="device-grid">${devices.map((device) => `
      <article class="card device-card">
        <div class="device-card-header">
          <span class="device-icon">${escapeHtml(String(formatSensorModel(device.name || device.type) || "D").slice(0, 2).toUpperCase())}</span>
          <span class="badge badge-${getStatusColor(device.status)}">${escapeHtml(getDeviceStatusLabel(device.status))}</span>
        </div>
        <h3>${escapeHtml(formatSensorModel(device.name) || "Dispositivo sem nome")}</h3>
        <div class="device-type">ID: ${escapeHtml(device.id)}</div>
        <div class="device-type">${escapeHtml(formatSensorModel(device.type) || "Tipo não informado")}</div>
        <p class="device-sync">Sincronização: ${escapeHtml(formatRelativeTime(device.lastSync))}</p>
        <div class="assignment-summary">
          ${device.organizationName ? `<span>Organização: <strong>${escapeHtml(device.organizationName)}</strong></span>` : ""}
          ${device.kind ? `<span>Grupo: <strong>${escapeHtml(device.groupName || "Disponível para vínculo")}</strong></span>` : ""}
          <span>Usuário: <strong>${escapeHtml(device.userName || "Não vinculado")}</strong></span>
          <span>Paciente: <strong>${escapeHtml(device.patientName || "Não vinculado")}</strong></span>
        </div>
        <div class="metadata-list">${renderMetadata(device.metadata)}</div>
      </article>`).join("")}</div>`;
  }

  async function loadDevices() {
    showLoading("devices-grid");
    const devices = await getDevices();
    renderDevices(Array.isArray(devices) ? devices : []);
  }

  document.addEventListener("DOMContentLoaded", loadDevices);
})();
