import { Router } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { ApiError } from "../lib/errors.js";
import {
  claimQuotaSlot as defaultClaimQuotaSlot,
  getQuotaSnapshot as defaultGetQuotaSnapshot,
  releaseQuotaSlot as defaultReleaseQuotaSlot,
} from "../repositories/deviceQuotaRepo.js";
import { createHostedBetaEpubFromTranscript as defaultCreateHostedBetaEpubFromTranscript } from "../services/hostedBetaPipeline.js";
import { createRequestId, logHostedEvent } from "../lib/hostedLogger.js";

const complianceSchema = z.object({
  for_personal_or_authorized_use_only: z.literal(true),
  no_commercial_use: z.literal(true),
});

const sourceContextSchema = z.object({
  source_type: z.string().trim().min(1).max(80),
  canonical_episode_url: z.string().trim().url().max(1000).optional(),
  trusted_title: z.string().trim().min(1).max(300),
  shownotes_text: z.string().trim().max(12000).optional(),
});

const deviceIdSchema = z
  .string()
  .trim()
  .min(12)
  .max(120)
  .regex(/^[A-Za-z0-9._:-]+$/, "device_id may only contain letters, numbers, dot, underscore, colon, and dash.");

const bootstrapRequestSchema = z.object({
  device_id: deviceIdSchema,
  extension_version: z.string().trim().max(40).optional(),
});

const betaEpubRequestSchema = z.object({
  device_id: deviceIdSchema,
  extension_version: z.string().trim().max(40).optional(),
  title: z.string().min(1).max(300),
  source_title: z.string().trim().min(1).max(300).optional(),
  language: z.string().min(1),
  transcript_text: z.string().min(10).max(120000),
  template_id: z.string().default("templateA-v0-book"),
  source_context: sourceContextSchema.optional(),
  metadata: z.record(z.unknown()).optional(),
  compliance_declaration: complianceSchema,
});

export function createBetaRouter({
  getQuotaSnapshot = defaultGetQuotaSnapshot,
  claimQuotaSlot = defaultClaimQuotaSlot,
  releaseQuotaSlot = defaultReleaseQuotaSlot,
  createHostedBetaEpubFromTranscript = defaultCreateHostedBetaEpubFromTranscript,
  betaDailyEbookLimit = config.betaDailyEbookLimit,
} = {}) {
  const router = Router();

  function mapQuotaPayload(snapshot) {
    return {
      device_id: snapshot.deviceId,
      quota: {
        limit_per_day: betaDailyEbookLimit,
        completed_today: snapshot.completedCount,
        remaining_today: Math.max(0, betaDailyEbookLimit - snapshot.completedCount),
        usage_date: snapshot.usageDate,
      },
    };
  }

  function assertQuotaAvailable(snapshot) {
    if (snapshot.claimed === false || snapshot.completedCount > betaDailyEbookLimit) {
      throw new ApiError(429, "DAILY_LIMIT_REACHED", `Daily beta limit reached for device ${snapshot.deviceId}.`);
    }
  }

  router.post("/bootstrap", async (req, res, next) => {
    try {
      const parsed = bootstrapRequestSchema.parse(req.body);
      const snapshot = await getQuotaSnapshot(parsed.device_id, parsed.extension_version);
      res.status(200).json({
        ok: true,
        ...mapQuotaPayload(snapshot),
      });
    } catch (error) {
      next(error);
    }
  });

  router.post("/epub/from-transcript", async (req, res, next) => {
    const requestId = createRequestId();
    try {
      const parsed = betaEpubRequestSchema.parse(req.body);
      logHostedEvent("info", "hosted_request_received", {
        request_id: requestId,
        device_id: parsed.device_id,
        title: parsed.title,
        route: "/beta/epub/from-transcript",
      });
      const claimedQuota = await claimQuotaSlot(parsed.device_id, parsed.extension_version);
      logHostedEvent("info", "hosted_quota_claim", {
        request_id: requestId,
        device_id: parsed.device_id,
        usage_date: claimedQuota.usageDate,
        completed_today: claimedQuota.completedCount,
        status: claimedQuota.claimed === false ? "denied" : "claimed",
      });
      assertQuotaAvailable(claimedQuota);
      let response;
      try {
        response = await createHostedBetaEpubFromTranscript({
          title: parsed.title,
          sourceTitle: parsed.source_title,
          language: parsed.language,
          transcriptText: parsed.transcript_text,
          sourceContext: parsed.source_context,
          metadata: parsed.metadata,
        }, {
          requestId,
        });
      } catch (error) {
        logHostedEvent("error", "hosted_generation_failure", {
          request_id: requestId,
          device_id: parsed.device_id,
          error_message: error instanceof Error ? error.message : String(error),
          status: "failed",
        });
        try {
          const releasedQuota = await releaseQuotaSlot(parsed.device_id, claimedQuota.usageDate);
          logHostedEvent("warn", "hosted_quota_rollback", {
            request_id: requestId,
            device_id: parsed.device_id,
            usage_date: claimedQuota.usageDate,
            completed_today: releasedQuota.completedCount,
            status: "released",
          });
        } catch (releaseError) {
          logHostedEvent("error", "hosted_quota_rollback", {
            request_id: requestId,
            device_id: parsed.device_id,
            usage_date: claimedQuota.usageDate,
            error_message: releaseError instanceof Error ? releaseError.message : String(releaseError),
            status: "failed",
          });
          const generationMessage = error instanceof Error ? error.message : "unknown generation error";
          const rollbackMessage = releaseError instanceof Error ? releaseError.message : "unknown rollback error";
          throw new ApiError(
            500,
            "QUOTA_ROLLBACK_FAILED",
            `Generation failed (${generationMessage}) and quota rollback also failed (${rollbackMessage}).`,
          );
        }
        throw error;
      }
      res.status(200).json({
        ...response,
        ...mapQuotaPayload(claimedQuota),
      });
      logHostedEvent("info", "hosted_request_succeeded", {
        request_id: requestId,
        device_id: parsed.device_id,
        job_id: response.job_id,
        status: "succeeded",
      });
    } catch (error) {
      logHostedEvent("error", "hosted_request_failed", {
        request_id: requestId,
        error_name: error instanceof Error ? error.name : typeof error,
        error_message: error instanceof Error ? error.message : String(error),
      });
      next(error);
    }
  });

  return router;
}

const betaRouter = createBetaRouter();

export { betaRouter };
