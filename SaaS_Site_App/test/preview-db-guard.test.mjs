import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const backend = fileURLToPath(new URL("../backend/db.js", import.meta.url));
const ref = "lgxnrbeaecsfyhzhznhp";
const url = (owner) => `postgresql://preview.${owner}:fixture@aws-1-us-west-2.pooler.supabase.com:5432/postgres`;

function loadDatabase(databaseUrl, previewRef) {
  return spawnSync(process.execPath, ["-e", "require(process.argv[1]).pool.end()", backend], {
    env: { ...process.env, VERCEL_ENV: "preview", DATABASE_URL: databaseUrl, SYNAPSEA_PREVIEW_DB_REF: previewRef },
    encoding: "utf8"
  });
}

test("Preview blocks an absent or mismatched Supabase reference before connecting", () => {
  for (const [databaseUrl, previewRef] of [[url(ref), ""], [url("wrongref"), ref]]) {
    const result = loadDatabase(databaseUrl, previewRef);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /banco Supabase isolado/);
  }
  assert.equal(loadDatabase(url(ref), ref).status, 0);
});
