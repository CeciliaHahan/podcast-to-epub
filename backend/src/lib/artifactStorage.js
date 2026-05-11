import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

export const ARTIFACT_METADATA_FILE = "artifact-metadata.json";
export const defaultArtifactsRoot = path.join(backendRoot, ".dev-artifacts");

function isNotFoundError(error) {
  return error?.code === "ENOENT";
}

export async function cleanupExpiredArtifacts({
  artifactsRoot = defaultArtifactsRoot,
  now = new Date(),
  maxDeleted = 20,
  excludeJobIds = [],
} = {}) {
  const excluded = new Set((excludeJobIds || []).map((value) => String(value || "").trim()).filter(Boolean));
  let entries;
  try {
    entries = await fs.readdir(artifactsRoot, { withFileTypes: true });
  } catch (error) {
    if (isNotFoundError(error)) {
      return {
        scanned_count: 0,
        deleted_count: 0,
        deleted_job_ids: [],
      };
    }
    throw error;
  }

  const deletedJobIds = [];
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    const jobId = String(entry.name || "").trim();
    if (!jobId || excluded.has(jobId)) {
      continue;
    }
    const metadataPath = path.join(artifactsRoot, jobId, ARTIFACT_METADATA_FILE);
    let metadataRaw;
    try {
      metadataRaw = await fs.readFile(metadataPath, "utf8");
    } catch (error) {
      if (isNotFoundError(error)) {
        continue;
      }
      throw error;
    }
    let metadata;
    try {
      metadata = JSON.parse(metadataRaw);
    } catch (_error) {
      continue;
    }
    if (!metadata?.expires_at || Date.parse(metadata.expires_at) > now.getTime()) {
      continue;
    }
    await fs.rm(path.join(artifactsRoot, jobId), { recursive: true, force: true });
    deletedJobIds.push(jobId);
    if (deletedJobIds.length >= maxDeleted) {
      break;
    }
  }

  return {
    scanned_count: entries.filter((entry) => entry.isDirectory()).length,
    deleted_count: deletedJobIds.length,
    deleted_job_ids: deletedJobIds,
  };
}
