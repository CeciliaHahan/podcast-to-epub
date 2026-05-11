import fs from "node:fs/promises";
import path from "node:path";

import { defaultArtifactsRoot } from "./artifactStorage.js";

function sanitizeFilename(input) {
  return String(input || "")
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}

function buildDebugFilename(payload) {
  const base =
    sanitizeFilename(payload?.source_import?.sourceTitle) ||
    sanitizeFilename(payload?.normalized_transcript?.plainText?.slice(0, 24)) ||
    "epub-debug";
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  return `${base || "epub-debug"}-debug-${timestamp}.json`;
}

export function extractJobIdFromDownloadUrl(downloadUrl = "") {
  const raw = String(downloadUrl || "").trim();
  if (!raw) {
    return "";
  }
  try {
    const parsed = new URL(raw);
    const match = parsed.pathname.match(/\/downloads\/([^/]+)\//u);
    return match ? String(match[1] || "").trim() : "";
  } catch (_error) {
    const match = raw.match(/\/downloads\/([^/]+)\//u);
    return match ? String(match[1] || "").trim() : "";
  }
}

export function readSnapshotJobId(payload = {}) {
  const directJobId = String(payload?.artifact_summary?.job_id || "").trim();
  if (directJobId) {
    return directJobId;
  }
  return extractJobIdFromDownloadUrl(payload?.artifact_summary?.download_url || "");
}

export async function listDebugSnapshotFiles(debugRunsRoot = path.join(defaultArtifactsRoot, "debug-runs")) {
  let dateEntries;
  try {
    dateEntries = await fs.readdir(debugRunsRoot, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT") {
      return [];
    }
    throw error;
  }
  const files = [];
  for (const entry of dateEntries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const dayDir = path.join(debugRunsRoot, entry.name);
    const names = await fs.readdir(dayDir, { withFileTypes: true });
    for (const child of names) {
      if (!child.isFile() || !child.name.endsWith(".json")) {
        continue;
      }
      const filePath = path.join(dayDir, child.name);
      const stats = await fs.stat(filePath);
      files.push({
        path: filePath,
        file_name: child.name,
        mtimeMs: stats.mtimeMs,
      });
    }
  }
  files.sort((left, right) => right.mtimeMs - left.mtimeMs);
  return files;
}

export async function findDebugSnapshotByJobId(jobId, { debugRunsRoot = path.join(defaultArtifactsRoot, "debug-runs") } = {}) {
  const normalizedJobId = String(jobId || "").trim();
  if (!normalizedJobId) {
    return null;
  }
  const files = await listDebugSnapshotFiles(debugRunsRoot);
  for (const file of files) {
    let payload;
    try {
      payload = JSON.parse(await fs.readFile(file.path, "utf8"));
    } catch (_error) {
      continue;
    }
    if (readSnapshotJobId(payload) !== normalizedJobId) {
      continue;
    }
    return {
      ...file,
      payload,
      matched_by: payload?.artifact_summary?.job_id ? "artifact_summary.job_id" : "artifact_summary.download_url",
    };
  }
  return null;
}

export async function writeDebugSnapshot(payload = {}, { debugRunsRoot = path.join(defaultArtifactsRoot, "debug-runs") } = {}) {
  const nextPayload = { ...(payload || {}) };
  const jobId = readSnapshotJobId(nextPayload);
  if (nextPayload?.artifact_summary && !nextPayload.artifact_summary.job_id && jobId) {
    nextPayload.artifact_summary = {
      ...nextPayload.artifact_summary,
      job_id: jobId,
    };
  }
  const dateStamp = new Date().toISOString().slice(0, 10);
  const outputDir = path.join(debugRunsRoot, dateStamp);
  await fs.mkdir(outputDir, { recursive: true });
  const filename = buildDebugFilename(nextPayload);
  const outputPath = path.join(outputDir, filename);
  await fs.writeFile(outputPath, JSON.stringify(nextPayload, null, 2), "utf8");
  return {
    ok: true,
    file_name: filename,
    path: outputPath,
    job_id: jobId || null,
    payload: nextPayload,
  };
}
