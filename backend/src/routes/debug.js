import express from "express";
import path from "node:path";

import { config } from "../config.js";
import { defaultArtifactsRoot } from "../lib/artifactStorage.js";
import { findDebugSnapshotByJobId, readSnapshotJobId, writeDebugSnapshot } from "../lib/debugSnapshots.js";

export function createDebugRouter({
  debugRunsRoot = path.join(defaultArtifactsRoot, "debug-runs"),
  debugCaptureEnabled = config.debugCaptureEnabled,
} = {}) {
  const router = express.Router();

  router.post("/debug/pipeline-snapshot", async (req, res) => {
    if (!debugCaptureEnabled) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Debug capture is disabled." } });
      return;
    }
    const payload = req.body || {};
    const saved = await writeDebugSnapshot(payload, { debugRunsRoot });
    res.status(200).json({
      ok: true,
      file_name: saved.file_name,
      path: saved.path,
      job_id: readSnapshotJobId(saved.payload) || null,
    });
  });

  router.get("/debug/pipeline-snapshot/:job_id", async (req, res) => {
    if (!debugCaptureEnabled) {
      res.status(404).json({ error: { code: "NOT_FOUND", message: "Debug capture is disabled." } });
      return;
    }
    const match = await findDebugSnapshotByJobId(req.params.job_id, { debugRunsRoot });
    if (!match) {
      res.status(404).json({
        error: {
          code: "DEBUG_SNAPSHOT_NOT_FOUND",
          message: `No debug snapshot found for job ${String(req.params.job_id || "").trim()}.`,
        },
      });
      return;
    }
    res.status(200).json({
      ok: true,
      job_id: readSnapshotJobId(match.payload),
      file_name: match.file_name,
      path: match.path,
      matched_by: match.matched_by,
      snapshot: match.payload,
    });
  });

  return router;
}
