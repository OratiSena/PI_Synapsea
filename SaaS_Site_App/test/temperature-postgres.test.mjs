import assert from "node:assert/strict";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { once } from "node:events";
import test from "node:test";

const databaseUrl = process.env.SYNAPSEA_TEST_DATABASE_URL;
const require = createRequire(import.meta.url);

test("API térmica com PostgreSQL descartável", { skip: !databaseUrl }, async (t) => {
  const database = new URL(databaseUrl);
  assert.ok(["127.0.0.1", "[::1]"].includes(database.hostname));
  assert.equal(database.pathname, "/synapsea_test");
  assert.equal(database.search, "");
  const { Pool } = require("pg");
  const admin = new Pool({ connectionString: databaseUrl });

  database.searchParams.set("options", "-c role=synapsea_runtime");
  process.env.DATABASE_URL = database.href;
  process.env.JWT_SECRET = randomBytes(32).toString("hex");
  const db = require("../backend/db");
  t.after(() => db.pool.end());
  assert.equal((await db.query("SELECT current_user AS role"))[0].role, "synapsea_runtime");

  const app = require("../app");
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const endpoint = "http://127.0.0.1:" + server.address().port + "/api/temperature";
  const viewer = await fetch(new URL("/pages/monitoring.html", endpoint));
  assert.equal(viewer.status, 200);
  assert.match(await viewer.text(), /thermal-canvas/);
  const engine = await fetch(new URL("/js/thermal-engine.js", endpoint));
  assert.equal(engine.status, 200);
  assert.match(await engine.text(), /export class ThermalEngine/);

  const owner = randomUUID(), other = randomUUID(), student = randomUUID();
  const patient = randomUUID(), group = randomUUID(), classroom = randomUUID(), organization = randomUUID();
  const devices = Array.from({ length: 4 }, () => randomUUID());
  const token = randomBytes(32).toString("hex");
  t.after(async () => {
    for (const table of ["temperature_readings", "alerts", "device_assignments"]) {
      await admin.query("DELETE FROM synapsea." + table + " WHERE device_id = ANY($1::varchar[])", [devices]);
    }
    await admin.query("DELETE FROM synapsea.devices WHERE id = ANY($1::varchar[])", [devices]);
    await admin.query("DELETE FROM synapsea.classes WHERE id = $1", [classroom]);
    await admin.query("DELETE FROM synapsea.organizations WHERE id = $1", [organization]);
    await admin.query("DELETE FROM synapsea.patients WHERE id = $1", [patient]);
    await admin.query("DELETE FROM synapsea.users WHERE id = ANY($1::uuid[])", [[owner, other, student]]);
    await admin.end();
  });
  const password = randomBytes(32).toString("hex");
  await admin.query(`INSERT INTO synapsea.users (id, name, email, password_hash)
    SELECT id, 'Teste local', id || '@example.invalid', $3 FROM unnest(ARRAY[$1::uuid, $2::uuid]) id`,
  [owner, other, password]);
  await admin.query("INSERT INTO synapsea.patients (id, user_id, name, identifier) VALUES ($1, $2, 'Teste local', $1::uuid::text)", [patient, owner]);
  await admin.query("INSERT INTO synapsea.organizations (id, name) VALUES ($1, 'Organização de teste')", [organization]);
  await admin.query("INSERT INTO synapsea.classes (id, name, organization_id) VALUES ($1, 'Turma de teste', $2)", [classroom, organization]);
  await admin.query("INSERT INTO synapsea.class_groups (id, class_id, name) VALUES ($1, $2, 'Grupo de teste')", [group, classroom]);
  await admin.query("INSERT INTO synapsea.users (id, name, email, password_hash, role) VALUES ($1, 'Aluno de teste', $2, $3, 'aluno')",
    [student, student + "@example.invalid", password]);
  await admin.query("INSERT INTO synapsea.organization_students (organization_id, student_id) VALUES ($1, $2)", [organization, student]);
  await admin.query("INSERT INTO synapsea.group_students (group_id, student_id) VALUES ($1, $2)", [group, student]);
  for (const [index, id] of devices.entries()) {
    if (index === 1) continue;
    const hash = createHash("sha256").update(index === 0 ? token : tokenFor(index)).digest("hex");
    await admin.query("INSERT INTO synapsea.devices (id, name, type, credential_hash) VALUES ($1, 'Teste', 'thermal', $2)", [id, hash]);
  }
  await admin.query(`INSERT INTO synapsea.device_assignments (device_id, patient_id, group_id, sensor_kind)
    VALUES ($1, $2, NULL, 'thermal'), ($3, $2, NULL, 'cardio')`,
  [devices[0], patient, devices[3]]);
  function tokenFor(index) { return createHash("sha256").update(token + index).digest("hex"); }

  const timestamp = "2026-12-04T07:10:00-03:00";
  function reading(width, height) {
    const grid = Array.from({ length: height }, () => Array(width).fill(27));
    grid[height - 1][width - 1] = 31;
    return { grid, minTemp: 27, avgTemp: 27 + 4 / (width * height), maxTemp: 31,
      hotspotX: width - 1, hotspotY: height - 1, timestamp };
  }
  async function post(data, index = 0, key = index ? tokenFor(index) : token) {
    const response = await fetch(endpoint, {
      method: "POST", headers: { "Content-Type": "application/json",
        ...(key ? { "X-Device-Id": devices[index], "X-Device-Token": key } : {}) },
      body: JSON.stringify(data)
    });
    return [response.status, await response.json()];
  }

  const hd = reading(80, 62);
  assert.equal((await post(hd, 0, ""))[0], 401);
  assert.equal((await post(hd, 0, randomBytes(32).toString("hex")))[0], 401);
  assert.equal((await post(hd, 2))[0], 403);
  assert.equal((await post(hd, 3))[0], 403);
  for (const patch of [
    { grid: [[27]] }, { grid: hd.grid.map((row, i) => i ? row : [null, ...row.slice(1)]) },
    { grid: hd.grid.map((row, i) => i ? row : [121, ...row.slice(1)]) },
    { avgTemp: 30 }, { hotspotX: 80 }, { hotspotX: 0 }, { interpolatedGrid: [] }
  ]) {
    assert.equal((await post({ ...hd, ...patch }))[0], 400);
  }

  const [status, { data }] = await post(hd);
  assert.equal(status, 201);
  assert.deepEqual(data.grid, hd.grid);
  assert.equal(data.patientId, patient);
  assert.equal(data.timestamp, "2026-12-04T10:10:00.000Z");
  assert.equal(data.avgTemp, "27.00");
  const { createToken } = require("../backend/utils/session-token");
  const pairing = await fetch(new URL(`/api/classes/groups/${group}/devices`, endpoint), {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer " + createToken({ id: student, session_version: 0 }) },
    body: JSON.stringify({ deviceId: devices[1], kind: "thermal" })
  });
  assert.equal(pairing.status, 201);
  const { data: paired } = await pairing.json();
  assert.equal(/^[a-f0-9]{64}$/.test(paired.token), true);
  const grouped = await post(hd, 1, paired.token);
  assert.equal(grouped[0], 201);
  assert.equal(grouped[1].data.groupId, group);
  const amg = reading(8, 8);
  amg.interpolatedGrid = Array.from({ length: 30 }, () => Array(30).fill(27));
  const [legacyStatus, legacy] = await post(amg);
  assert.equal(legacyStatus, 201);
  assert.equal(legacy.data.interpolatedGrid.length, 30);
  assert.equal(legacy.data.interpolationWidth, 30);

  const latest = await fetch(endpoint + "/latest", { headers: { Authorization: "Bearer " + createToken({ id: student, session_version: 0 }) } });
  assert.equal(latest.status, 200);
  assert.equal(latest.headers.get("cache-control"), "private, no-store");
  assert.equal((await latest.json()).data.id, grouped[1].data.id);
  const next = reading(80, 62);
  next.grid[61][79] = 32;
  next.maxTemp = 32;
  next.avgTemp = 27 + 5 / (80 * 62);
  next.timestamp = "2026-12-04T07:10:00.500-03:00";
  const advanced = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json", Prefer: "return=minimal",
      "X-Device-Id": devices[1], "X-Device-Token": paired.token },
    body: JSON.stringify(next)
  });
  assert.equal(advanced.status, 201);
  assert.equal(advanced.headers.get("preference-applied"), "return=minimal");
  assert.equal(await advanced.text(), "");
  const refreshed = await fetch(endpoint + "/latest", { headers: { Authorization: "Bearer " + createToken({ id: student, session_version: 0 }) } });
  assert.equal(refreshed.status, 200);
  const latestData = (await refreshed.json()).data;
  assert.equal(latestData.timestamp, "2026-12-04T10:10:00.500Z");
  assert.equal(latestData.grid[61][79], 32);
  for (const [id, expected] of [[owner, 2], [other, 0], [student, 2]]) {
    const access = createToken({ id, session_version: 0 });
    const response = await fetch(endpoint + "/history", { headers: { Authorization: "Bearer " + access } });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.length, expected);
  }
  const persisted = await admin.query("SELECT count(*)::int AS count FROM synapsea.temperature_readings WHERE device_id = ANY($1::varchar[])", [devices]);
  assert.equal(persisted.rows[0].count, 4);

  process.env.SYNAPSEA_THERMAL_DEMO_USER_ID = student;
  process.env.SYNAPSEA_THERMAL_DEMO_DEVICE_ID = devices[1];
  t.after(() => {
    delete process.env.SYNAPSEA_THERMAL_DEMO_USER_ID;
    delete process.env.SYNAPSEA_THERMAL_DEMO_DEVICE_ID;
  });
  const demoHeaders = { Authorization: "Bearer " + createToken({ id: student, session_version: 0 }) };
  const demoReading = await fetch(endpoint + "/latest", { headers: demoHeaders });
  assert.equal((await demoReading.json()).data.deviceId, devices[1]);
  const foreignReading = await fetch(endpoint + "/latest?deviceId=" + devices[0], { headers: demoHeaders });
  assert.equal((await foreignReading.json()).data, null);
  const demoDevices = await fetch(new URL("/api/devices", endpoint), { headers: demoHeaders });
  assert.deepEqual((await demoDevices.json()).data.map(({ id }) => id), [devices[1]]);
  for (const path of ["/api/temperature/history", "/api/patients", "/api/vitals/latest"]) {
    const response = await fetch(new URL(path, endpoint), { headers: demoHeaders });
    assert.equal(response.status, 403);
  }
});
