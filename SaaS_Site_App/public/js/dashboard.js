(function () {
  "use strict";

  const metrics = [
    { key: "bpm", valueId: "metric-bpm", statusId: "status-bpm", decimals: 0 },
    { key: "spo2", valueId: "metric-spo2", statusId: "status-spo2", decimals: 0 },
    { key: "temperature", valueId: "metric-temperature", statusId: "status-temperature", decimals: 1 },
    { key: "stressIndex", valueId: "metric-stress", statusId: "status-stress", decimals: 0 },
    { key: "respiration", valueId: "metric-respiration", statusId: "status-respiration", decimals: 0 }
  ];

  function resetMetrics() {
    metrics.forEach((metric) => {
      setText(metric.valueId, "--");
      setText(metric.statusId, "Aguardando leitura");
    });
    setText("metric-general", "--");
    setText("status-general", "Aguardando dados");
  }

  function renderVitals(vitals, simulated) {
    resetMetrics();
    if (!vitals) return;
    metrics.forEach((metric) => {
      setText(metric.valueId, vitals[metric.key] == null ? "--" : formatValue(vitals[metric.key], metric.decimals));
      const status = vitals[metric.key] == null ? (simulated ? "Sem dado simulado" : "Sem leitura")
        : simulated ? "Leitura simulada" : "Leitura recebida";
      setText(metric.statusId, status);
    });
    if (simulated) {
      setText("metric-general", vitals.generalStatus || "--");
      setText("status-general", "Estado definido pelo cenário");
      return;
    }
    const status = calculateGeneralStatus(vitals);
    setText("metric-general", getStatusLabel(status));
    setText("status-general", status === "unknown" ? "Aguardando dados" : "Indicador estimado");
  }

  function renderAlerts(alerts, simulated) {
    const container = document.getElementById("dashboard-alerts");
    if (!container) return;
    if (!alerts.length) {
      showEmptyState(container, simulated ? "Este cenário não contém alertas simulados." : "Nenhum alerta da PCB selecionada.");
      return;
    }
    container.innerHTML = `<div class="compact-list">${alerts.slice(0, 4).map((alert) => `
      <div class="compact-item">
        <div class="compact-item-main">
          <strong>${escapeHtml(alert.title || "Alerta")}</strong>
          <span>${escapeHtml(simulated ? `${alert.minute} min no cenário` : formatRelativeTime(alert.timestamp))}</span>
        </div>
        <span class="badge badge-${simulated ? "info" : getStatusColor(alert.type)}">${escapeHtml(simulated ? "Simulado" : getAlertTypeLabel(alert.type))}</span>
      </div>`).join("")}</div>`;
  }

  function renderDevices(source, simulation) {
    const container = document.getElementById("dashboard-devices");
    if (!container) return;
    if (simulation) {
      container.innerHTML = `<div class="compact-item">
        <div class="compact-item-main"><strong>${escapeHtml(simulation.name)}</strong><span>Fonte dos dados</span></div>
        <span class="badge badge-info">Simulação</span>
      </div>`;
      return;
    }
    if (!source) {
      showEmptyState(container, "Nenhuma PCB disponível.");
      return;
    }
    container.innerHTML = `<div class="compact-list">${source.devices.map((device) => `
      <div class="compact-item">
        <div class="compact-item-main">
          <strong>${escapeHtml(source.devices.length === 1 ? source.label : device.name || device.id)}</strong>
          <span>${escapeHtml(formatRelativeTime(device.lastSync))}</span>
        </div>
        <span class="badge badge-${getStatusColor(device.status)}">${escapeHtml(getDeviceStatusLabel(device.status))}</span>
      </div>`).join("")}</div>`;
  }

  function renderTemperatureMetric(temperature, vitals, simulated) {
    const valid = window.isValidTemperatureReading?.(temperature);
    const value = valid ? temperature.maxTemp : vitals?.temperature;
    setText("metric-temperature", value == null ? "--" : formatValue(value, 1));
    setText(
      "status-temperature",
      simulated ? (value == null ? "Sem dado simulado" : "Máxima superficial simulada")
        : valid && temperature.timestamp
        ? `Máxima, atualizada ${formatRelativeTime(temperature.timestamp)}`
        : value != null ? "Leitura da PCB selecionada"
          : "Sem leitura térmica"
    );
  }

  function renderInsight(insight, simulated) {
    const container = document.getElementById("dashboard-insight");
    const badge = document.getElementById("insight-level");
    if (!container || !badge) return;
    if (!insight) {
      badge.className = "badge";
      badge.textContent = simulated ? "Simulação" : "Aguardando dados";
      showEmptyState(container, simulated ? "Confira as observações do cenário simulado." : "A análise será exibida quando houver leituras disponíveis.");
      return;
    }
    const color = getStatusColor(insight.level);
    badge.className = `badge badge-${color}`;
    badge.textContent = getStatusLabel(insight.level);
    container.innerHTML = `
      <div class="insight-content">
        <span class="insight-mark" aria-hidden="true">IA</span>
        <div>
          <h3>${escapeHtml(insight.title || "Análise educacional")}</h3>
          <p>${escapeHtml(insight.message || "Sem observações no momento.")}</p>
          <strong>${escapeHtml(insight.recommendation || "")}</strong>
          <small>${escapeHtml(insight.disclaimer || "")}</small>
        </div>
      </div>`;
  }

  // Atualização dos cartões cardíacos: rápida e leve (só a última leitura),
  // separada da atualização completa (histórico, alertas, dispositivos).
  const FAST_REFRESH_MS = 2000;
  const FULL_REFRESH_MS = Math.max(API_CONFIG.refreshInterval, 10000);
  // O firmware omite as grandezas que não estão válidas naquele instante.
  // Cada cartão mostra a última leitura válida por até HOLD_MS, com a idade;
  // depois disso volta a "Sem leitura". Dedo retirado limpa tudo na hora.
  const HOLD_MS = 15000;
  let currentSource = null;
  let held = {};
  let heldKey = "";
  let fastBusy = false;

  function absorbVitals(sourceKey, vitals) {
    if (heldKey !== sourceKey) {
      held = {};
      heldKey = sourceKey;
    }
    if (!vitals) return;
    const ts = Date.parse(vitals.timestamp) || 0;
    if (held.lastTs && ts < held.lastTs) return;  // leitura mais antiga que a já vista
    if (ts > (held.lastTs || 0)) {
      held.lastTs = ts;
      held.seenAt = Date.now();
    }
    if (vitals.fingerDetected === false) {
      held = { lastTs: held.lastTs, seenAt: held.seenAt, noFinger: true };
      return;
    }
    held.noFinger = false;
    metrics.forEach(({ key }) => {
      if (vitals[key] != null && vitals[key] !== "") held[key] = { value: vitals[key], ts };
    });
  }

  function heldVitals() {
    const values = {};
    const ages = {};
    // Idade medida pelo relógio do dispositivo (diferença entre leituras) mais o
    // tempo local desde a última leitura nova: imune a relógios desalinhados.
    const sinceSeen = held.seenAt ? Date.now() - held.seenAt : 0;
    metrics.forEach(({ key }) => {
      const entry = held[key];
      if (!entry) return;
      const age = Math.max(0, held.lastTs - entry.ts) + sinceSeen;
      if (age <= HOLD_MS) {
        values[key] = entry.value;
        ages[key] = age;
      }
    });
    return { values, ages };
  }

  function renderBoardVitals() {
    const { values, ages } = heldVitals();
    metrics.forEach((metric) => {
      if (metric.key === "temperature") return;  // cartão térmico tem renderização própria
      if (values[metric.key] == null) {
        setText(metric.valueId, "--");
        setText(metric.statusId, held.noFinger ? "Sem dedo no sensor" : "Sem leitura");
        return;
      }
      setText(metric.valueId, formatValue(values[metric.key], metric.decimals));
      const seconds = Math.round(ages[metric.key] / 1000);
      setText(metric.statusId, seconds <= 3 ? "Leitura recebida agora" : `Leitura de ${seconds} s atrás`);
    });
    const status = calculateGeneralStatus(values);
    setText("metric-general", getStatusLabel(status));
    setText("status-general", status === "unknown"
      ? (held.noFinger ? "Sem dedo no sensor" : "Aguardando dados") : "Indicador estimado");
  }

  function cardiacQuery(source) {
    const params = new URLSearchParams([["deviceId", source.devices[0].id]]);
    if (source.groupId) params.set("groupId", source.groupId);
    return `?${params}`;
  }

  async function refreshVitalsFast() {
    const source = currentSource;
    if (fastBusy || document.hidden || source?.type !== "pcb") return;
    fastBusy = true;
    try {
      const vitals = await getLatestVitals(cardiacQuery(source));
      if (source !== currentSource) return;
      if (vitals) absorbVitals(source.key, vitals);
      renderBoardVitals();  // mesmo sem resposta: atualiza a idade e expira valores antigos
    } finally {
      fastBusy = false;
    }
  }

  const selector = document.getElementById("dashboard-source");
  const empty = { vitals: null, history: [], temperature: null, temperatureHistory: [], alerts: [], insight: null };
  let options = [];
  let manualSource = "";
  let chartData = { ...empty, simulated: false };
  let version = 0;
  let refreshing = false;

  function deviceLabel(device) {
    const name = formatSensorModel(device.name || device.type) || "PCB";
    return [name, device.id, device.groupName].filter(Boolean).join(" · ");
  }

  function boardSources(devices) {
    const boards = devices.filter((device) => device?.id);
    const groups = new Map();
    for (const device of boards) {
      if (!device.groupId || !["cardio", "thermal"].includes(device.kind)) continue;
      if (!groups.has(device.groupId)) groups.set(device.groupId, {});
      groups.get(device.groupId)[device.kind] = device;
    }
    const pairs = [...groups].filter(([, devices]) => devices.cardio && devices.thermal);
    const pairedIds = new Set(pairs.flatMap(([, { cardio, thermal }]) => [cardio.id, thermal.id]));
    const labels = pairs.map(([, { cardio, thermal }]) => {
      const isDemoPatient = cardio.metadata?.simulated === true && thermal.metadata?.simulated === true
        && cardio.patientId && cardio.patientId === thermal.patientId && cardio.patientName;
      return isDemoPatient ? cardio.patientName : `PCB ${cardio.groupName || "do grupo"}`;
    });
    const combined = pairs.map(([groupId, { cardio, thermal }], index) => {
      const label = labels[index];
      const context = [cardio.className, cardio.organizationName].filter(Boolean).join(" · ");
      return { key: `group:${groupId}`, type: "pcb", groupId, devices: [cardio, thermal],
        label: labels.indexOf(label) !== labels.lastIndexOf(label) && context ? `${label} · ${context}` : label,
        lastSync: Math.max(Date.parse(cardio.lastSync) || 0, Date.parse(thermal.lastSync) || 0) };
    });
    return [...combined, ...boards.filter((device) => !pairedIds.has(device.id)).map((device) =>
      ({ key: `pcb:${device.id}`, type: "pcb", groupId: device.groupId, devices: [device],
        label: deviceLabel(device), lastSync: Date.parse(device.lastSync) || 0 }))];
  }

  function renderOptions(source) {
    const entries = options.length ? options : [{ key: "", label: "Nenhuma fonte disponível" }];
    if (selector.options.length !== entries.length || entries.some(({ key, label }, index) =>
      selector.options[index].value !== key || selector.options[index].text !== label)) {
      selector.replaceChildren(...entries.map((entry) => new Option(entry.label, entry.key)));
    }
    const selected = source?.key || "";
    if (selector.value !== selected) selector.value = selected;
    selector.disabled = !options.length;
  }

  async function automaticSource(boards, simulation) {
    if (!boards.length) return simulation;
    const sorted = [...boards].sort((a, b) => b.lastSync - a.lastSync);
    if (!simulation) return sorted[0];
    // Choose a real source with visible readings before falling back to the simulation.
    const [vitals, thermal] = await Promise.all([getLatestVitals(), getLatestTemperature()]);
    const recent = [vitals, window.isValidTemperatureReading?.(thermal) ? thermal : null]
      .filter(Boolean).sort((a, b) => (Date.parse(b.timestamp) || 0) - (Date.parse(a.timestamp) || 0));
    return recent.map((reading) => boards.find((board) =>
      (!board.groupId || reading.groupId === board.groupId) &&
      board.devices.some((device) => device.id === reading.deviceId))).find(Boolean)
      || (sorted[0].lastSync ? sorted[0] : simulation);
  }

  async function readBoard(source) {
    const [first, second] = source.devices;
    const makeQuery = (...devices) => {
      const params = new URLSearchParams(devices.map((device) => ["deviceId", device.id]));
      if (source.groupId) params.set("groupId", source.groupId);
      return `?${params}`;
    };
    const cardiacQuery = makeQuery(first);
    const thermalQuery = second ? makeQuery(second) : cardiacQuery;
    const combinedQuery = second ? makeQuery(first, second) : cardiacQuery;
    const [vitals, history, temperature, temperatureHistory, alerts, insight] = await Promise.all([
      getLatestVitals(cardiacQuery), getVitalsHistory(cardiacQuery), getLatestTemperature(thermalQuery),
      getTemperatureHistory(thermalQuery), getAlerts(combinedQuery), getLatestInsight(combinedQuery)
    ]);
    return { vitals, history, temperature, temperatureHistory, alerts, insight };
  }

  function renderChart() {
    renderVitalsChart("vitals-chart", chartData.history, chartData.temperatureHistory, chartData.simulated);
  }

  function setSummary(id, count, total, unit, emptyLabel, loading) {
    const item = document.getElementById(id);
    const percentage = total ? Math.round(100 * count / total) : null;
    item.style.setProperty("--summary-progress", `${percentage ?? 0}%`);
    item.querySelector("[data-value]").textContent = percentage == null ? "—" : `${percentage}%`;
    item.querySelector("[data-count]").textContent = total
      ? `${count} de ${total} ${unit}`
      : loading ? "Carregando dados…" : emptyLabel;
  }

  function renderSummary(readings, thermalReadings, alerts, simulated, loading) {
    const vitalCount = readings.filter((reading) =>
      [reading.bpm, reading.spo2, reading.respiration].every((value) =>
        value != null && value !== "" && safeNumber(value) !== null)
    ).length;
    const thermalCount = simulated ? thermalReadings.length
      : thermalReadings.filter(window.isValidTemperatureReading).length;
    const events = simulated ? alerts.length : alerts.filter((alert) => alert.type === "critical").length;
    setText("dashboard-summary-context", simulated
      ? "Registros e eventos deste cenário simulado."
      : "Histórico e alertas da fonte selecionada.");
    const eventsCard = document.getElementById("summary-alerts");
    eventsCard.querySelector("[data-label]").textContent = simulated ? "Momentos com evento" : "Alertas críticos";
    eventsCard.querySelector("[data-description]").textContent = simulated
      ? "Parcela das leituras do cenário" : "Parcela dos alertas recentes";
    setSummary("summary-vitals", vitalCount, readings.length, "leituras", "Sem leituras de sinais vitais", loading);
    setSummary("summary-thermal", thermalCount, readings.length + thermalCount, "registros", "Sem registros no histórico", loading);
    setSummary("summary-alerts", events, simulated ? readings.length : alerts.length,
      simulated ? "leituras" : "alertas", simulated ? "Sem leituras simuladas" : "Sem alertas registrados", loading);
  }

  function renderDashboard(source, data = empty, loading = false) {
    const simulated = source?.type === "simulation";
    const board = source?.type === "pcb" ? source : null;
    const combined = board?.devices.length === 2;
    const readings = simulated ? [...source.item.readings].sort((a, b) => a.minute - b.minute) : data.history;
    const vitals = simulated ? readings[readings.length - 1] : data.vitals;
    const temperature = simulated ? vitals?.thermal : data.temperature;
    const temperatureHistory = simulated ? readings.filter((reading) => window.isValidTemperatureReading?.(reading.thermal))
      .map(({ thermal, minute }) => ({ ...thermal, minute })) : data.temperatureHistory;
    const alerts = simulated ? readings.filter((reading) => reading.event).map(({ minute, event }) =>
      ({ minute, title: event })).reverse() : Array.isArray(data.alerts) ? data.alerts : [];
    document.getElementById("dashboard-simulation-notice").classList.toggle("hidden", !simulated);
    document.getElementById("dashboard-simulation-case").classList.toggle("hidden", !simulated);
    setText("dashboard-chart-title", simulated ? "Histórico simulado" : "Histórico de medições");
    setText("dashboard-chart-description", simulated ? "Tempo decorrido no cenário."
      : combined ? "Leituras cardíacas e térmicas do grupo." : "Leituras da PCB selecionada.");

    if (simulated) {
      const item = source.item;
      setText("dashboard-simulation-label", `${item.name} · ${item.age} anos · ${item.organizationName}`);
      setText("dashboard-simulation-observations", item.observations);
      document.getElementById("dashboard-simulation-readings").innerHTML = readings.map((reading) => `<tr>
        <td>${escapeHtml(reading.minute)} min</td><td>${escapeHtml(reading.bpm)}</td><td>${escapeHtml(reading.spo2)}%</td>
        <td>${escapeHtml(reading.thermal?.maxTemp == null ? "—" : formatValue(reading.thermal.maxTemp, 1))}</td>
        <td>${escapeHtml(reading.respiration ?? "—")}</td><td>${escapeHtml(reading.stressIndex ?? "—")}</td>
      </tr>`).join("");
    }
    currentSource = source;
    if (board) {
      absorbVitals(board.key, vitals);
      renderBoardVitals();
    } else {
      renderVitals(vitals, simulated);
    }
    chartData = { history: readings, temperatureHistory, simulated };
    renderChart();
    renderSummary(readings, temperatureHistory, alerts, simulated, loading);
    renderTemperatureMetric(temperature, vitals, simulated);
    renderAlerts(alerts, simulated);
    renderDevices(board, simulated ? source.item : null);
    setText("dashboard-device-card-title", simulated ? "Fonte dos dados" : combined ? board.label : "PCB selecionada");
    setText("dashboard-device-description", simulated ? "Cenário educacional."
      : combined ? "Placas cardíaca e térmica do grupo." : "Última sincronização informada.");
    renderInsight(data.insight, simulated);
    setText("dashboard-thermal-canvas-source", simulated ? "Temperatura superficial simulada." : "Visualização da leitura térmica mais recente.");
    renderThermalHeatmap("dashboard-thermal-canvas", temperature,
      simulated ? "Este cenário não contém mapa térmico." : "Sem mapa térmico da PCB selecionada.", simulated, source?.key);

    const hasReadings = Boolean(vitals || data.temperature || readings?.length || data.temperatureHistory?.length);
    const message = document.getElementById("dashboard-api-message");
    message.classList.toggle("hidden", simulated || hasReadings);
    message.querySelector("span").textContent = loading ? "Carregando dados da PCB selecionada…"
      : SynapseaAPI.isOnline === false ? "Aguardando conexão com o sistema."
        : board ? "A fonte selecionada ainda não enviou leituras."
          : "Nenhuma leitura disponível. Conecte uma PCB para iniciar o monitoramento.";
  }

  async function loadDashboard(force = false) {
    if (refreshing && !force) return;
    refreshing = true;
    const current = ++version;
    try {
      const [devices, simulations] = await Promise.all([getDevices(), getPatientSimulations()]);
      if (current !== version) return;
      const boards = boardSources(Array.isArray(devices) ? devices : []);
      const cases = (Array.isArray(simulations) ? simulations : []).filter((item) => Array.isArray(item?.readings) && item.readings.length).map((item) =>
        ({ item, key: `simulation:${item.id}`, label: `Simulação · ${item.name}`, type: "simulation" }));
      options = [...boards, ...cases];
      const manual = options.find((entry) => entry.key === manualSource);
      const simulation = cases[0];
      let source = manual || await automaticSource(boards, simulation);
      if (current !== version) return;
      const data = source?.type === "pcb" ? await readBoard(source) : empty;
      if (current !== version) return;
      const noRealReadings = !data.vitals && !data.history?.length && !data.temperature && !data.temperatureHistory?.length;
      if (!manual && source?.type === "pcb" && simulation && noRealReadings) source = simulation;
      renderOptions(source);
      renderDashboard(source, source?.type === "simulation" ? empty : data);
    } finally {
      if (current === version) refreshing = false;
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    selector.addEventListener("change", () => {
      manualSource = selector.value;
      renderDashboard(options.find((entry) => entry.key === manualSource), empty, true);
      loadDashboard(true);
    });
    loadDashboard();
    window.setInterval(loadDashboard, FULL_REFRESH_MS);
    window.setInterval(refreshVitalsFast, FAST_REFRESH_MS);
    let resizeTimer;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(renderChart, 180);
    });
  });
})();
