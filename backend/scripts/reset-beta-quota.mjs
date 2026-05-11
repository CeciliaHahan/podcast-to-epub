import dotenv from "dotenv";
import pg from "pg";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, "../.env") });

const { Pool } = pg;

function readArg(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) {
    return "";
  }
  return String(process.argv[index + 1] || "").trim();
}

function usageAndExit(message = "") {
  if (message) {
    console.error(message);
  }
  console.error("Usage:");
  console.error("  npm run quota:reset -- --device-id <device_id>");
  console.error("  node scripts/reset-beta-quota.mjs --device-id <device_id>");
  process.exit(1);
}

const deviceId = readArg("--device-id");
const databaseUrl = String(process.env.DATABASE_URL || "").trim();

if (!databaseUrl) {
  usageAndExit("DATABASE_URL is required.");
}

const pool = new Pool({ connectionString: databaseUrl });

try {
  if (!deviceId) {
    const rows = await pool.query(`
      SELECT device_id, usage_date::text, completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE usage_date = current_date
      ORDER BY updated_at DESC
    `);
    console.log(JSON.stringify(rows.rows, null, 2));
    usageAndExit("Missing --device-id. Listed today's device usage above.");
  }

  const before = await pool.query(
    `
      SELECT completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE device_id = $1 AND usage_date = current_date
      LIMIT 1
    `,
    [deviceId],
  );

  await pool.query(
    `
      UPDATE beta_daily_ebook_usage
      SET completed_ebook_count = 0,
          updated_at = NOW()
      WHERE device_id = $1 AND usage_date = current_date
    `,
    [deviceId],
  );

  const after = await pool.query(
    `
      SELECT completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE device_id = $1 AND usage_date = current_date
      LIMIT 1
    `,
    [deviceId],
  );

  console.log(
    JSON.stringify(
      {
        device_id: deviceId,
        usage_date: "today",
        before: Number(before.rows[0]?.completed_ebook_count ?? 0),
        after: Number(after.rows[0]?.completed_ebook_count ?? 0),
      },
      null,
      2,
    ),
  );
} finally {
  await pool.end();
}
