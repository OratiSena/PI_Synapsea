import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const script = (name) => readFile(new URL("../public/js/" + name, import.meta.url), "utf8");
const window = {
  location: { protocol: "https:", origin: "https://example.invalid", host: "example.invalid" },
  dispatchEvent() {},
  setTimeout, clearTimeout, addEventListener() {}
};
let status = 200;
const clock = Date.now();
let now = clock;
const mockedDate = { now: () => now, parse: Date.parse };
let reading = { id: "frame", timestamp: new Date(clock).toISOString(), deviceId: "thermal" };
let cacheMode;
let completeDevices;
const deviceResponse = new Promise((resolve) => { completeDevices = resolve; });
window.authFetch = async (url, options) => {
  if (url.endsWith("temperature/latest")) {
    cacheMode = options.cache;
    return { ok: status === 200, status, json: async () => ({ data: reading }) };
  }
  return deviceResponse;
};
runInNewContext(await script("data.js"), {
  window, AbortController, CustomEvent: class {}, localStorage: { getItem: () => null },
  console: { warn() {} }
});

let ready;
let drawn;
let draws = 0;
let nextDelay;
const timers = [];
const text = {};
window.setTimeout = (callback, delay) => {
  if (callback.name === "loadMonitoring") {
    timers.push(callback);
    nextDelay = delay;
  }
};
runInNewContext(await script("monitoring.js"), {
  window, performance, Date: mockedDate, API_CONFIG: window.API_CONFIG, getLatestTemperature: window.getLatestTemperature,
  getDevices: window.getDevices,
  document: {
    addEventListener: (event, callback) => { if (event === "DOMContentLoaded") ready = callback; },
    getElementById: () => ({})
  },
  setText: (id, value) => { text[id] = value; },
  formatTemperature: () => "27 °C", formatDateTime: (value) => value,
  formatRelativeTime: () => "agora", showEmptyState() {},
  renderThermalHeatmap(_canvas, data) { draws++; drawn = data; return Boolean(data); }
});

ready();
assert.equal(timers.length, 0);
await new Promise(setImmediate);
assert.equal(timers.length, 1);
assert.equal(cacheMode, "no-store");
assert.equal(drawn.id, "frame");
assert.equal(text["thermal-connection"], "Equipamento online");
assert.equal(text["heatmap-time"], `Última leitura: ${reading.timestamp} · agora`);
assert.ok(nextDelay > 900 && nextDelay <= 1000);
completeDevices({ ok: true, json: async () => ({ data: [] }) });

reading = { ...reading };
await timers.shift()();
assert.equal(draws, 2);

status = 503;
await timers.shift()();
assert.equal(drawn.id, "frame");
assert.equal(text["thermal-connection"], "Conexão com o site indisponível");
assert.equal(text["heatmap-time"], `Última leitura: ${reading.timestamp} · agora`);
assert.equal(timers.length, 1);
assert.ok(nextDelay > 2900 && nextDelay <= 3000);

status = 200;
now = clock + 10_000;
await timers.shift()();
assert.equal(text["thermal-connection"], "Equipamento online");
now++;
await timers.shift()();
assert.equal(text["thermal-connection"], "Conexão instável");
assert.equal(drawn.id, "frame");
now = clock + 30_000;
await timers.shift()();
assert.equal(text["thermal-connection"], "Conexão instável");
now++;
await timers.shift()();
assert.equal(text["thermal-connection"], "Equipamento offline");
assert.equal(text["heatmap-time"], `Última leitura: ${reading.timestamp} · agora`);
assert.equal(drawn.id, "frame");

reading = { ...reading, id: "recovery-1", createdAt: new Date(now).toISOString() };
await timers.shift()();
assert.equal(text["thermal-connection"], "Conexão instável");
await timers.shift()();
assert.equal(text["thermal-connection"], "Conexão instável");
reading = { ...reading, id: "recovery-2" };
await timers.shift()();
assert.equal(text["thermal-connection"], "Equipamento online");

status = 403;
await timers.shift()();
assert.equal(drawn, null);
assert.equal(text["temp-max"], "--");
assert.equal(text["heatmap-time"], "Nenhuma leitura disponível");
