import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import fs from "node:fs/promises";
import path from "node:path";
import { ARTIFACT_METADATA_FILE, cleanupExpiredArtifacts, defaultArtifactsRoot } from "../lib/artifactStorage.js";
import { ApiError } from "../lib/errors.js";
import { createRequestId, logHostedEvent } from "../lib/hostedLogger.js";

function inferArtifactType(fileName) {
  if (fileName.endsWith(".epub")) return "epub";
  if (fileName.endsWith(".pdf")) return "pdf";
  if (fileName.endsWith(".md")) return "md";
  return null;
}

function hasMatchingDownloadToken(candidate, expected) {
  const candidateBuffer = Buffer.from(String(candidate || "").trim());
  const expectedBuffer = Buffer.from(String(expected || "").trim());
  if (!candidateBuffer.length || candidateBuffer.length !== expectedBuffer.length) {
    return false;
  }
  return timingSafeEqual(candidateBuffer, expectedBuffer);
}

export function createDownloadsRouter({ artifactsRoot = defaultArtifactsRoot } = {}) {
  const router = Router();

  async function readArtifactMetadata(jobId) {
    const metadataPath = path.join(artifactsRoot, jobId, ARTIFACT_METADATA_FILE);
    try {
      const raw = await fs.readFile(metadataPath, "utf8");
      return JSON.parse(raw);
    } catch (_error) {
      throw new ApiError(404, "NOT_FOUND", "Artifact metadata not found.");
    }
  }

  async function deleteArtifactJob(jobId) {
    await fs.rm(path.join(artifactsRoot, jobId), { recursive: true, force: true });
  }

  router.get("/downloads/:job_id/:file_name", async (req, res, next) => {
    const requestId = createRequestId("dl");
    try {
      const jobId = path.basename(String(req.params.job_id || ""));
      const fileName = path.basename(String(req.params.file_name || ""));
      if (!jobId || !fileName) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          status: "invalid_path",
        });
        throw new ApiError(400, "INVALID_INPUT", "Invalid download path.");
      }

      const cleanupSummary = await cleanupExpiredArtifacts({
        artifactsRoot,
        excludeJobIds: [jobId],
      });
      if (cleanupSummary.deleted_count > 0) {
        logHostedEvent("info", "artifact_cleanup", {
          request_id: requestId,
          deleted_count: cleanupSummary.deleted_count,
          deleted_job_ids: cleanupSummary.deleted_job_ids,
        });
      }

      const artifactMetadata = await readArtifactMetadata(jobId);
      if (!hasMatchingDownloadToken(req.query.token, artifactMetadata.download_token)) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "invalid_token",
        });
        throw new ApiError(403, "FORBIDDEN", "Invalid download token.");
      }
      if (String(artifactMetadata.file_name || "") !== fileName) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "metadata_mismatch",
        });
        throw new ApiError(404, "NOT_FOUND", "Artifact not found.");
      }
      if (artifactMetadata.expires_at && Date.parse(artifactMetadata.expires_at) <= Date.now()) {
        await deleteArtifactJob(jobId);
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "expired",
        });
        throw new ApiError(410, "ARTIFACT_EXPIRED", "Artifact download link has expired.");
      }

      const artifactType = inferArtifactType(fileName);
      if (!artifactType) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "unsupported_type",
        });
        throw new ApiError(400, "INVALID_INPUT", "Unsupported artifact type.");
      }

      const storagePath = path.join(artifactsRoot, jobId, fileName);
      let stat;
      try {
        stat = await fs.stat(storagePath);
      } catch (_error) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "artifact_missing",
        });
        throw new ApiError(404, "NOT_FOUND", "Artifact not found.");
      }

      if (!stat.isFile()) {
        logHostedEvent("warn", "download_denied", {
          request_id: requestId,
          job_id: jobId,
          file_name: fileName,
          status: "artifact_not_file",
        });
        throw new ApiError(404, "NOT_FOUND", "Artifact not found.");
      }

      const contentType =
        artifactType === "epub"
          ? "application/epub+zip"
          : artifactType === "pdf"
            ? "application/pdf"
            : "text/markdown; charset=utf-8";

      res.setHeader("Content-Type", contentType);
      res.download(storagePath, fileName);
      logHostedEvent("info", "download_success", {
        request_id: requestId,
        job_id: jobId,
        file_name: fileName,
        status: "succeeded",
      });
    } catch (error) {
      next(error);
    }
  });

  return router;
}

const downloadsRouter = createDownloadsRouter();

export { downloadsRouter };
