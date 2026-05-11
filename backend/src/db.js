import pg from "pg";
import { config } from "./config.js";

const { Pool } = pg;

const pool = config.databaseEnabled
  ? new Pool({
      connectionString: config.databaseUrl,
    })
  : null;

function persistenceDisabledError(operation) {
  return new Error(`DATABASE_URL is not configured. Database-backed ${operation} is unavailable.`);
}

export async function query(text, values) {
  if (!pool) {
    throw persistenceDisabledError("queries");
  }
  return pool.query(text, values);
}

export async function withTransaction(run) {
  if (!pool) {
    throw persistenceDisabledError("transactions");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await run(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function isDatabaseEnabled() {
  return Boolean(pool);
}
