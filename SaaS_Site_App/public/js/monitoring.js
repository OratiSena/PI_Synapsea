(function () {
  "use strict";

  const unavailable = Symbol("temperature unavailable");
  const frameInterval = 400;
  const retryInterval = 3000;
  let lastReading = null;

  function hasStaleTimestamp(timestamp) {
    const capturedAt = Date.parse(timestamp);
    return !Number.isFinite(capturedAt) ||
      Date.now() - capturedAt > Math.max(15000, API_CONFIG.refreshInterval * 3);
  }

  function renderConnection(available = true) {
    const timestamp = lastReading?.timestamp;
    const hasTimestamp = Number.isFinite(Date.parse(timestamp));
    const badge = document.getElementById("thermal-connection");
    let label = "Aguardando leitura";
    let color = "info";
    if (!available) {
      label = "Conexão com o site indisponível";
      color = "warning";
    } else if (hasTimestamp) {
      const stale = hasStaleTimestamp(timestamp);
      label = stale ? "Equipamento offline" : "Equipamento online";
      color = stale ? "warning" : "success";
    }
    badge.className = `badge badge-${color}`;
    if (badge.textContent !== label) setText("thermal-connection", label);
    document.getElementById("heatmap-time").dateTime = hasTimestamp ? timestamp : "";
    setText("heatmap-time", hasTimestamp ? `Última leitura: ${formatDateTime(timestamp)}` : "Nenhuma leitura disponível");
  }

  function renderTemperature(data) {
    const reading = renderThermalHeatmap("thermal-canvas", data) ? data : null;
    if (!reading) setText("thermal-canvas-source", "Aguardando matriz válida");
    setText("temp-max", reading ? formatTemperature(reading.maxTemp) : "--");
    setText("temp-avg", reading ? formatTemperature(reading.avgTemp) : "--");
    setText("temp-min", reading ? formatTemperature(reading.minTemp) : "--");
  }

  function renderSensorDevice(devices, reading) {
    const container = document.getElementById("sensor-device-status");
    const device = (reading?.deviceId && devices.find((item) => item.id === reading.deviceId))
      || devices.find((item) => item.kind === "thermal" ||
      [item.type, item.name].some((label) =>
        typeof label === "string" && /MI0802|Waveshare|AMG8833/i.test(label)));
    if (!device) {
      showEmptyState(container, "Nenhum dispositivo térmico foi informado pela API.");
      return;
    }
    const status = device.status === "connected" && (!device.lastSync || hasStaleTimestamp(device.lastSync))
      ? "offline" : device.status;
    container.innerHTML = `
      <div class="compact-item">
        <div class="compact-item-main">
          <strong>${escapeHtml(device.name || "Dispositivo térmico")}</strong>
          <span>${escapeHtml(formatRelativeTime(device.lastSync))}</span>
        </div>
        <span class="badge badge-${getStatusColor(status)}">${escapeHtml(getDeviceStatusLabel(status))}</span>
      </div>`;
  }

  async function loadMonitoring() {
    const started = performance.now();
    let interval = frameInterval;
    try {
      if (document.hidden) return;
      const temperature = await getLatestTemperature("", unavailable);
      if (temperature === unavailable) {
        interval = retryInterval;
        renderConnection(false);
        return;
      }
      if (temperature !== lastReading && (!temperature?.id || temperature.id !== lastReading?.id)) {
        lastReading = temperature;
        renderTemperature(lastReading);
      }
      renderConnection();
    } finally {
      window.setTimeout(loadMonitoring, Math.max(100, interval - (performance.now() - started)));
    }
  }

  async function loadSensorDevice() {
    try {
      if (document.hidden) return;
      const devices = await getDevices();
      renderSensorDevice(Array.isArray(devices) ? devices : [], lastReading);
    } finally {
      window.setTimeout(loadSensorDevice, API_CONFIG.refreshInterval);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderTemperature(null);
    loadMonitoring();
    loadSensorDevice();
  });
  window.addEventListener("resize", () => renderTemperature(lastReading));
})();
