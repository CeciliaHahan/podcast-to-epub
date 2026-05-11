import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { config } from "../src/config.js";
import { isDatabaseEnabled, query } from "../src/db.js";
import { claimQuotaSlot, getQuotaSnapshot, releaseQuotaSlot } from "../src/repositories/deviceQuotaRepo.js";

async function deleteDeviceQuotaState(deviceId) {
  await query("DELETE FROM beta_devices WHERE device_id = $1", [deviceId]);
}

test("claimQuotaSlot stays within the postgres quota limit under concurrent claims", async (t) => {
  if (!isDatabaseEnabled()) {
    t.skip("DATABASE_URL is required for the real Postgres quota concurrency test.");
    return;
  }

  const deviceId = `quota_concurrency_${randomUUID()}`;
  const extensionVersion = "test-concurrency";
  const quotaLimit = config.betaDailyEbookLimit;
  const attemptCount = Math.max(quotaLimit + 3, quotaLimit * 2);

  await deleteDeviceQuotaState(deviceId);
  t.after(async () => {
    await deleteDeviceQuotaState(deviceId);
  });

  const claimResults = await Promise.all(
    Array.from({ length: attemptCount }, () => claimQuotaSlot(deviceId, extensionVersion)),
  );

  const claimedResults = claimResults.filter((result) => result.claimed === true);
  const deniedResults = claimResults.filter((result) => result.claimed === false);
  const usageDate = claimResults[0]?.usageDate;

  assert.ok(usageDate, "expected a usage date from concurrent claim results");
  assert.equal(claimedResults.length, quotaLimit);
  assert.equal(deniedResults.length, attemptCount - quotaLimit);
  assert.ok(
    claimedResults.every(
      (result) =>
        result.deviceId === deviceId &&
        result.usageDate === usageDate &&
        result.completedCount >= 1 &&
        result.completedCount <= quotaLimit,
    ),
  );
  assert.ok(
    deniedResults.every(
      (result) =>
        result.deviceId === deviceId &&
        result.usageDate === usageDate &&
        result.completedCount === quotaLimit,
    ),
  );

  const snapshotAfterClaims = await getQuotaSnapshot(deviceId, extensionVersion);
  assert.equal(snapshotAfterClaims.completedCount, quotaLimit);

  const rowAfterClaims = await query(
    `
      SELECT completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE device_id = $1 AND usage_date = $2::date
      LIMIT 1
    `,
    [deviceId, usageDate],
  );
  assert.equal(Number(rowAfterClaims.rows[0]?.completed_ebook_count ?? 0), quotaLimit);

  const releaseResults = await Promise.all(
    claimedResults.map(() => releaseQuotaSlot(deviceId, usageDate)),
  );
  assert.ok(releaseResults.every((result) => result.completedCount >= 0));

  const snapshotAfterReleases = await getQuotaSnapshot(deviceId, extensionVersion);
  assert.equal(snapshotAfterReleases.completedCount, 0);

  const extraRelease = await releaseQuotaSlot(deviceId, usageDate);
  assert.equal(extraRelease.completedCount, 0);

  const rowAfterReleases = await query(
    `
      SELECT completed_ebook_count
      FROM beta_daily_ebook_usage
      WHERE device_id = $1 AND usage_date = $2::date
      LIMIT 1
    `,
    [deviceId, usageDate],
  );
  assert.equal(Number(rowAfterReleases.rows[0]?.completed_ebook_count ?? 0), 0);
});
