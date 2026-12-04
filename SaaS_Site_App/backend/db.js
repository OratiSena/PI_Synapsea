const { Pool } = require("pg");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");

function databaseOptions() {
  if (!process.env.DATABASE_URL) throw new Error("Configure DATABASE_URL para o PostgreSQL.");
  const url = new URL(process.env.DATABASE_URL);
  const isSupabase = /\.(?:supabase\.co|pooler\.supabase\.com)$/.test(url.hostname);
  if (!isSupabase) return { connectionString: url.href };
  // pg's URL SSL arguments override a separately supplied certificate.
  for (const option of ["sslmode", "sslcert", "sslkey", "sslrootcert"]) url.searchParams.delete(option);
  return {
    connectionString: url.href,
    ssl: { ca: readFileSync(join(__dirname, "supabase-ca.crt")), rejectUnauthorized: true }
  };
}

const pool = new Pool({
  ...databaseOptions(),
  max: 4,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 5_000
});
pool.on("error", (error) => console.error("Conexao PostgreSQL encerrada:", error.code));

async function query(sql, params = [], client = pool) {
  let index = 0;
  // Route SQL uses ? only for parameters. Values always go through the driver.
  const statement = sql.replaceAll("?", () => `$${++index}`);
  if (index !== params.length) throw new Error("Quantidade de parametros SQL invalida.");
  const result = await client.query(statement, params);
  return result.fields.length
    ? result.rows
    : { affectedRows: result.rowCount };
}

async function transaction(callback) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await callback((sql, params) => query(sql, params, client));
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { pool, query, transaction };
