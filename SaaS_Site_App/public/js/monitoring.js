(function () {
  "use strict";

  const unavailable = Symbol("temperature unavailable");
  const frameInterval = 1000;
  const retryInterval = 3000;
  const onlineAge = 10_000;
  const offlineAge = 30_000;
  const connectionLabels = {
    waiting: ["Aguardando leitura", "info"],
    online: ["Equipamento online", "success"],
    unstable: ["Conexão instável", "warning"],
    offline: ["Equipamento offline", "danger"],
    unavailable: ["Conexão com o site indisponível", "warning"]
  };
  let lastReading = null;
  let devices = [];
  let connection = "waiting";
  let recoveryFrame = null;
  let apiAvailable = true;

  function readingConnection(timestamp) {
    const stamp = Date.parse(timestamp);
    if (!Number.isFinite(stamp)) return "waiting";
    const age = Date.now() - stamp;
    if (age > offlineAge) return "offline";
    if (age > onlineAge) return "unstable";
    return "online";
  }

  function updateConnection(newFrame) {
    const observed = readingConnection(lastReading?.createdAt ?? lastReading?.timestamp);
    if (observed !== "online" || !["unstable", "offline"].includes(connection)) {
      connection = observed;
      recoveryFrame = null;
    } else if (newFrame) {
      const frame = lastReading.id ?? lastReading.timestamp;
      if (recoveryFrame && recoveryFrame !== frame) {
        connection = "online";
        recoveryFrame = null;
      } else {
        connection = "unstable";
        recoveryFrame = frame;
      }
    }
  }

  function renderConnection() {
    const timestamp = lastReading?.timestamp;
    const hasTimestamp = Number.isFinite(Date.parse(timestamp));
    const badge = document.getElementById("thermal-connection");
    const [label, color] = connectionLabels[apiAvailable ? connection : "unavailable"];
    badge.className = `badge badge-${color}`;
    if (badge.textContent !== label) setText("thermal-connection", label);
    document.getElementById("heatmap-time").dateTime = hasTimestamp ? timestamp : "";
    setText("heatmap-time", hasTimestamp
      ? `Última leitura: ${formatDateTime(timestamp)} · ${formatRelativeTime(timestamp)}`
      : "Nenhuma leitura disponível");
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
    const state = !apiAvailable ? "unavailable"
      : device.id === reading?.deviceId ? connection : readingConnection(device.lastSync);
    const [label, color] = connectionLabels[state];
    const lastSync = device.id === reading?.deviceId ? reading.createdAt ?? reading.timestamp : device.lastSync;
    container.innerHTML = `
      <div class="compact-item">
        <div class="compact-item-main">
          <strong>${escapeHtml(device.name || "Dispositivo térmico")}</strong>
          <span>${escapeHtml(formatRelativeTime(lastSync))}</span>
        </div>
        <span class="badge badge-${color}">${escapeHtml(label)}</span>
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
        apiAvailable = false;
        updateConnection(false);
        renderConnection();
        renderSensorDevice(devices, lastReading);
        return;
      }
      apiAvailable = true;
      const newFrame = temperature !== lastReading && (!temperature?.id || temperature.id !== lastReading?.id);
      if (newFrame) {
        if (temperature?.deviceId !== lastReading?.deviceId) {
          connection = "waiting";
          recoveryFrame = null;
        }
        lastReading = temperature;
        renderTemperature(lastReading);
      }
      updateConnection(newFrame);
      renderConnection();
      renderSensorDevice(devices, lastReading);
    } finally {
      window.setTimeout(loadMonitoring, Math.max(100, interval - (performance.now() - started)));
    }
  }

  async function loadSensorDevice() {
    try {
      if (document.hidden) return;
      const response = await getDevices();
      if (Array.isArray(response) && apiAvailable) devices = response;
      renderSensorDevice(devices, lastReading);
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
