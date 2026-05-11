import { config } from "../config.js";
import { isDatabaseEnabled, query, withTransaction } from "../db.js";
import { ApiError } from "../lib/errors.js";

let bootstrapPromise = null;

function requireDatabase() {
  if (!isDatabaseEnabled()) {
    throw new ApiError(503, "DB_REQUIRED", "DATABASE_URL is required for hosted-key beta quota.");
  }
}

function readUsageDate(now = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: config.quotaTimezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  return formatter.format(now);
}

async function ensureTables() {
  requireDatabase();
  if (!bootstrapPromise) {
    bootstrapPromise = (async () => {
      await query(`
        CREATE TABLE IF NOT EXISTS beta_devices (
          device_id TEXT PRIMARY KEY,
          extension_version TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
      `);
      await query(`
        CREATE TABLE IF NOT EXISTS beta_daily_ebook_usage (
          device_id TEXT NOT NULL REFERENCES beta_devices(device_id) ON DELETE CASCADE,
          usage_date DATE NOT NULL,
          completed_ebook_count INTEGER NOT NULL DEFAULT 0,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          PRIMARY KEY (device_id, usage_date)
        )
      `);
    })().catch((error) => {
      bootstrapPromise = null;
      throw error;
    });
  }
  await bootstrapPromise;
}

async function ensureDevice(deviceId, extensionVersion = "", db = { query }) {
  await ensureTables();
  await db.query(
    `
      INSERT INTO beta_devices (device_id, extension_version, created_at, last_seen_at)
      VALUES ($1, $2, NOW(), NOW())
      ON CONFLICT (device_id)
      DO UPDATE SET
        extension_version = EXCLUDED.extension_version,
        last_seen_at = NOW()
    `,
    [deviceId, extensionVersion || null],
  );
}

export async function getQuotaSnapshot(deviceId, extensionVersion = "") {
  await ensureDevice(deviceId, extensionVersion);
  const usageDate = readUsageDate();
  const result = await query(
    `
      SELECT completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE device_id = $1 AND usage_date = $2::date
      LIMIT 1
    `,
    [deviceId, usageDate],
  );
  const completedCount = Number(result.rows[0]?.completed_ebook_count ?? 0);
  return {
    deviceId,
    usageDate,
    completedCount,
  };
}

export async function claimQuotaSlot(deviceId, extensionVersion = "") {
  const usageDate = readUsageDate();
  await ensureTables();
  return withTransaction(async (client) => {
    await ensureDevice(deviceId, extensionVersion, client);
    const result = await client.query(
      `
        INSERT INTO beta_daily_ebook_usage (device_id, usage_date, completed_ebook_count, updated_at)
        VALUES ($1, $2::date, 1, NOW())
        ON CONFLICT (device_id, usage_date)
        DO UPDATE SET
          completed_ebook_count = beta_daily_ebook_usage.completed_ebook_count + 1,
          updated_at = NOW()
        WHERE beta_daily_ebook_usage.completed_ebook_count < $3
        RETURNING completed_ebook_count
      `,
      [deviceId, usageDate, config.betaDailyEbookLimit],
    );
    if (result.rowCount > 0) {
      return {
        deviceId,
        usageDate,
        completedCount: Number(result.rows[0]?.completed_ebook_count ?? 1),
        claimed: true,
      };
    }
    const snapshotResult = await client.query(
      `
        SELECT completed_ebook_count
        FROM beta_daily_ebook_usage
        WHERE device_id = $1 AND usage_date = $2::date
        LIMIT 1
      `,
      [deviceId, usageDate],
    );
    return {
      deviceId,
      usageDate,
      completedCount: Number(snapshotResult.rows[0]?.completed_ebook_count ?? 0),
      claimed: false,
    };
  });
}

export async function releaseQuotaSlot(deviceId, usageDate) {
  await ensureTables();
  const result = await query(
    `
      UPDATE beta_daily_ebook_usage
      SET
        completed_ebook_count = GREATEST(completed_ebook_count - 1, 0),
        updated_at = NOW()
      WHERE device_id = $1 AND usage_date = $2::date
      RETURNING completed_ebook_count
    `,
    [deviceId, usageDate],
  );
  return {
    deviceId,
    usageDate,
    completedCount: Number(result.rows[0]?.completed_ebook_count ?? 0),
  };
}
