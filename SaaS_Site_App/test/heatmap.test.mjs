import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const toModule = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const heatmap = await readFile(new URL("../public/js/heatmap.js", import.meta.url), "utf8");
const engine = toModule(await readFile(new URL("../public/js/thermal-engine.js", import.meta.url), "utf8"));
const elements = new Map();

function canvas() {
  const context = {
    writes: 0,
    createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData() { this.writes++; },
    drawImage(source) { this.source = source; },
    arc(x, y) { this.hotspot = [x, y]; },
    setTransform() {}, clearRect() {}, beginPath() {}, stroke() {}, moveTo() {}, lineTo() {}
  };
  return {
    context, getContext: () => context, parentElement: { clientWidth: 400 }, style: {},
    classList: { add() {}, remove() {} }, setAttribute() {}
  };
}

function setup(id) {
  const target = canvas();
  const bar = { style: {} }, min = {}, max = {};
  elements.set(id, target);
  elements.set(id + "-scale", {
    classList: { toggle(_name, hidden) { this.hidden = hidden; } },
    querySelector: (selector) => ({
      ".temperature-scale": bar, "[data-scale-min]": min, "[data-scale-max]": max
    })[selector]
  });
  return { target, bar, min, max };
}

globalThis.window = { devicePixelRatio: 2 };
globalThis.document = { getElementById: (id) => elements.get(id), createElement: canvas };
globalThis.getComputedStyle = () => ({ paddingLeft: "0", paddingRight: "0" });
globalThis.formatTemperature = (value) => String(value);

function reading(id, width, height, min = 20, max = 40, deviceId = "a") {
  const grid = Array.from({ length: height }, () => Array(width).fill(min));
  grid[height - 1][width - 1] = max;
  return { id, grid, minTemp: String(min), avgTemp: min + (max - min) / (width * height),
    maxTemp: max, hotspotX: width - 1, hotspotY: height - 1, deviceId };
}

async function load(engineUrl) {
  await import(toModule(heatmap.replace("./thermal-engine.js", engineUrl)));
}

async function waitFor(condition) {
  for (let tries = 0; tries < 30; tries++) {
    if (condition()) return;
    await new Promise((resolve) => setImmediate(resolve));
  }
  assert.fail("O motor não terminou de carregar");
}

const first = setup("first");
const second = setup("second");
const a = reading("one", 80, 62);
const b = reading("two", 80, 62, 25, 35);
const original = structuredClone(a);
await load(engine);
window.renderThermalHeatmap("first", a);
await waitFor(() => first.target.context.source?.width === 960);
assert.deepEqual([first.target.context.source.width, first.target.context.source.height], [960, 744]);
assert.deepEqual([first.target.width, first.target.height], [800, 620]);
assert.deepEqual(first.target.context.hotspot, [397.5, 307.5]);
assert.match(first.bar.style.background, /rgb\(15,12,42\)/);
assert.deepEqual(a, original);

const narrowed = window.renderThermalHeatmap("first", b);
assert.deepEqual([narrowed.min, narrowed.max], [20.5, 39.5]);
const image = first.target.context.source;
window.renderThermalHeatmap("first", structuredClone(b));
assert.equal(image.context.writes, 2);
assert.deepEqual([first.min.textContent, first.max.textContent], ["20.5", "39.5"]);
assert.equal(window.renderThermalHeatmap("second", b).min, 25);
assert.equal(window.renderThermalHeatmap("first", { ...b, deviceId: "b" }).min, 25);
assert.equal(window.renderThermalHeatmap("first", { ...b, minTemp: null }), null);
assert.equal(window.isValidTemperatureReading({ ...b, grid: [[20]] }), false);
b.grid[0][0] = null;
assert.equal(window.isValidTemperatureReading(b), false);

const amg = reading("legacy", 8, 8);
window.renderThermalHeatmap("first", amg);
assert.equal(first.target.context.source.width, 8);
amg.interpolatedGrid = Array.from({ length: 30 }, () => Array(30).fill(24));
amg.interpolationWidth = amg.interpolationHeight = 30;
window.renderThermalHeatmap("first", amg);
assert.equal(first.target.context.source.width, 30);
assert.equal(first.target.height, 800);
assert.match(first.bar.style.background, /rgb\(14,76,146\)/);

await load("data:text/javascript,throw%20new%20Error()");
window.renderThermalHeatmap("first", a);
await new Promise((resolve) => setImmediate(resolve));
assert.equal(first.target.context.source.width, 80);
assert.equal(first.target.context.source.height, 62);
console.log("PASS: Suave HD, escala, isolamento, quadro repetido, hotspot, AMG8833 e fallback.");

const helpers = await readFile(new URL("../public/js/utils.js", import.meta.url), "utf8");
const dates = {};
runInNewContext(helpers, { window: dates });
assert.match(dates.formatDateTime("2026-12-04T10:10:00Z"), /07:10/);
assert.equal(dates.localCalendarDate("2026-12-04T02:59:59Z"), "2026-12-03");
assert.equal(dates.localCalendarDate("2026-12-04T03:00:00Z"), "2026-12-04");
assert.equal(dates.localCalendarDate("inválido"), "");
