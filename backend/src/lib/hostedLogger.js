import { randomBytes } from "node:crypto";

function omitUndefinedFields(value) {
  return Object.fromEntries(
    Object.entries(value || {}).filter(([, item]) => item !== undefined),
  );
}

export function createRequestId(prefix = "req") {
  return `${prefix}_${randomBytes(8).toString("hex")}`;
}

export function logHostedEvent(level, event, fields = {}) {
  const payload = omitUndefinedFields({
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  });
  const line = JSON.stringify(payload);
  if (level === "error") {
    console.error(line);
    return;
  }
  if (level === "warn") {
    console.warn(line);
    return;
  }
  console.log(line);
}
