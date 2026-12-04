(function () {
  "use strict";

  const legacyPalette = [
    [0, [14, 76, 146]], [0.33, [0, 190, 160]],
    [0.66, [250, 204, 21]], [1, [239, 68, 68]]
  ];
  const canvasStates = new WeakMap();
  const pending = new Map();
  let engineModule;
  let engine;
  let loading = true;

  import("./thermal-engine.js")
    .then((module) => {
      engine = new module.ThermalEngine();
      engineModule = module;
    })
    .catch(() => console.warn("[Synapsea] Suave HD indisponível. Usando a matriz nativa."))
    .finally(() => {
      loading = false;
      for (const args of pending.values()) renderThermalHeatmap(...args);
      pending.clear();
    });

  function isTemperature(value) {
    return Number.isFinite(value) && value >= -20 && value <= 120;
  }

  function isMatrix(grid, columns, rows) {
    return Array.isArray(grid) && grid.length === rows
      && grid.every((row) => Array.isArray(row) && row.length === columns && row.every(isTemperature));
  }

  function sensorFor(grid) {
    if (isMatrix(grid, 80, 62)) return "MI0802";
    if (isMatrix(grid, 8, 8)) return "AMG8833";
    return null;
  }

  function statistic(value) {
    if (typeof value === "string" && value.trim()) return Number(value);
    return typeof value === "number" ? value : NaN;
  }

  function readingRange(data) {
    const min = statistic(data.minTemp);
    const avg = statistic(data.avgTemp);
    const max = statistic(data.maxTemp);
    return isTemperature(min) && isTemperature(avg) && isTemperature(max)
      && min <= avg && avg <= max ? { min, max } : null;
  }

  function isValidTemperatureReading(data) {
    return Boolean(data && sensorFor(data.grid) && readingRange(data));
  }

  function gradient(stops) {
    const colors = stops.map(([position, rgb]) => `rgb(${rgb.join(",")}) ${position * 100}%`);
    return `linear-gradient(90deg, ${colors.join(", ")})`;
  }

  function colorLegacy(grid, rgba, min, max) {
    let pixel = 0;
    for (const row of grid) {
      for (const value of row) {
        const ratio = min === max ? 0.5 : Math.min(1, Math.max(0, (value - min) / (max - min)));
        const end = legacyPalette.findIndex(([position], index) => index > 0 && ratio <= position);
        const [startPosition, startColor] = legacyPalette[end - 1];
        const [endPosition, endColor] = legacyPalette[end];
        const mix = (ratio - startPosition) / (endPosition - startPosition);
        for (let channel = 0; channel < 3; channel += 1) {
          rgba[pixel++] = Math.round(startColor[channel] + (endColor[channel] - startColor[channel]) * mix);
        }
        rgba[pixel++] = 255;
      }
    }
  }

  function renderHD(state, data, range) {
    const key = data.id ?? data.timestamp ?? data.grid;
    if (!state.frame || state.frame.key !== key) {
      const native = new Float32Array(engineModule.N);
      data.grid.forEach((row, index) => native.set(row, index * engineModule.W));
      const previous = state.frame;
      const filtered = engineModule.temporal(previous?.filtered, native, 0.2);
      const spatial = engineModule.denoise(filtered, "hybrid", 0.4);
      const upper = Math.max(range.max, range.min + 1);
      const min = previous && range.min > previous.min ? previous.min * 0.9 + range.min * 0.1 : range.min;
      const max = previous && upper < previous.max ? previous.max * 0.9 + upper * 0.1 : upper;
      const values = engine.upscale(spatial, "smooth");
      engineModule.colorize(values, state.pixels.data, min, max, "iron", 1);
      state.context.putImageData(state.pixels, 0, 0);
      state.frame = { key, filtered, min, max };
    }
    return state.frame;
  }

  function showLegend(canvasId, details) {
    const bar = document.getElementById(`${canvasId}-scale`);
    if (!bar) return;
    bar.classList.toggle("hidden", !details);
    if (!details) return;
    bar.querySelector(".temperature-scale").style.background = gradient(details.palette);
    bar.querySelector("[data-scale-min]").textContent = formatTemperature(details.min);
    bar.querySelector("[data-scale-max]").textContent = formatTemperature(details.max);
  }

  function renderThermalHeatmap(canvasId, data, emptyMessage = "Aguardando leitura térmica válida.", simulated = false, sourceId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return null;
    pending.delete(canvasId);
    const sensor = sensorFor(data?.grid);
    const range = sensor && readingRange(data);
    const empty = document.getElementById(`${canvasId}-empty`);
    if (!range) {
      canvas.classList.add("hidden");
      canvasStates.delete(canvas);
      showLegend(canvasId, null);
      if (empty) {
        empty.classList.remove("hidden");
        showEmptyState(empty, emptyMessage);
      }
      return null;
    }

    const mi = sensor === "MI0802";
    const hd = mi && Boolean(engine);
    if (mi && loading) pending.set(canvasId, [canvasId, data, emptyMessage, simulated, sourceId]);
    const nativeRows = data.grid.length;
    const nativeColumns = data.grid[0].length;
    const interpolated = !mi && Number(data.interpolationWidth) === 30
      && Number(data.interpolationHeight) === 30 && isMatrix(data.interpolatedGrid, 30, 30);
    const grid = interpolated ? data.interpolatedGrid : data.grid;
    const columns = hd ? engineModule.OW : grid[0].length;
    const rows = hd ? engineModule.OH : grid.length;
    const stream = JSON.stringify([simulated, sourceId, data.deviceId, data.patientId, data.groupId, sensor]);
    let state = canvasStates.get(canvas);
    if (!state || state.stream !== stream || state.source.width !== columns || state.source.height !== rows) {
      const source = document.createElement("canvas");
      source.width = columns;
      source.height = rows;
      const context = source.getContext("2d");
      state = { stream, source, context, pixels: context.createImageData(columns, rows) };
      canvasStates.set(canvas, state);
    }

    let palette = legacyPalette;
    let scale = range;
    if (hd) {
      scale = renderHD(state, data, range);
      palette = engineModule.palettes.iron.map((rgb, index, colors) => [index / (colors.length - 1), rgb]);
    } else {
      colorLegacy(grid, state.pixels.data, range.min, range.max);
      state.context.putImageData(state.pixels, 0, 0);
    }

    canvas.classList.remove("hidden");
    empty?.classList.add("hidden");
    canvas.setAttribute("aria-label", `Mapa térmico ${sensor} ${nativeColumns}×${nativeRows}${simulated ? " simulado" : ""}`);
    const parent = canvas.parentElement;
    const style = getComputedStyle(parent);
    const width = Math.max(1, Math.min(620, Math.floor(parent.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight))));
    const height = width * nativeRows / nativeColumns;
    const dpr = window.devicePixelRatio || 1;
    const pixelWidth = Math.max(1, Math.round(width * dpr));
    const pixelHeight = Math.max(1, Math.round(height * dpr));
    if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
    if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(state.source, 0, 0, width, height);

    const { hotspotX, hotspotY } = data;
    if (Number.isInteger(hotspotX) && hotspotX >= 0 && hotspotX < nativeColumns
      && Number.isInteger(hotspotY) && hotspotY >= 0 && hotspotY < nativeRows) {
      const x = (hotspotX + 0.5) * width / nativeColumns;
      const y = (hotspotY + 0.5) * height / nativeRows;
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(9, width / nativeColumns * 0.18), 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x - 14, y);
      ctx.lineTo(x + 14, y);
      ctx.moveTo(x, y - 14);
      ctx.lineTo(x, y + 14);
      ctx.stroke();
    }

    const details = { min: scale.min, max: scale.max, palette };
    showLegend(canvasId, details);
    const sourceLabel = document.getElementById(`${canvasId}-source`);
    if (sourceLabel) {
      const processing = hd ? "Suave HD · visualização 960×744"
        : interpolated ? "Matriz visual 30×30 recebida" : "Interpolação no navegador";
      sourceLabel.textContent = `${simulated ? "Simulação · " : ""}${sensor} · ${nativeColumns}×${nativeRows} nativos · ${processing}`;
    }
    return details;
  }

  window.renderThermalHeatmap = renderThermalHeatmap;
  window.isValidTemperatureReading = isValidTemperatureReading;
})();
