import { randomBytes } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {
  DEFAULT_LLM_SETTINGS,
  createBookletDraftFromWorkingNotes as defaultCreateBookletDraftFromWorkingNotes,
  createWorkingNotesFromTranscript as defaultCreateWorkingNotesFromTranscript,
  createEpubFromBookletDraft as defaultCreateEpubFromBookletDraft,
  normalizeTranscriptInput,
} from "../../../shared/pipeline/runtime-neutral.js";
import { buildExportSourceInput } from "../../../extension/shared/pipeline/export-source.js";
import { config } from "../config.js";
import { ARTIFACT_METADATA_FILE, cleanupExpiredArtifacts, defaultArtifactsRoot } from "../lib/artifactStorage.js";
import { writeDebugSnapshot } from "../lib/debugSnapshots.js";
import { ApiError } from "../lib/errors.js";
import { logHostedEvent } from "../lib/hostedLogger.js";

function createHostedSettings() {
  const llmApiKey = String(config.llmApiKey || "").trim();
  if (!llmApiKey) {
    throw new ApiError(503, "HOSTED_LLM_KEY_MISSING", "Hosted beta backend is missing OPENROUTER_API_KEY or OPENAI_API_KEY.");
  }
  return {
    ...DEFAULT_LLM_SETTINGS,
    llmApiKey,
    llmBaseUrl: config.llmBaseUrl || DEFAULT_LLM_SETTINGS.llmBaseUrl,
    llmModel: config.llmModel || DEFAULT_LLM_SETTINGS.llmModel,
    reasoningEffort: config.llmReasoningEffort || DEFAULT_LLM_SETTINGS.reasoningEffort,
    temperature: Number.isFinite(config.llmTemperature) ? config.llmTemperature : undefined,
  };
}

function mergeStages(...groups) {
  return groups.flat().map((stage) => ({
    ...stage,
    config: {
      ...(stage.config || {}),
      execution_mode: "hosted_beta",
    },
  }));
}

function createHostedRuntimeStage({ title = "", sourceTitle = "", settings } = {}) {
  return {
    stage: "runtime",
    input: {
      requested_title: String(title || "").trim() || null,
      source_title_hint: String(sourceTitle || "").trim() || null,
    },
    config: {
      execution_mode: "hosted_beta",
      runtime_version: config.runtimeVersion,
      runtime_environment: config.runtimeEnvironment,
      llm_model: settings?.llmModel || DEFAULT_LLM_SETTINGS.llmModel,
      llm_reasoning_effort: settings?.reasoningEffort || DEFAULT_LLM_SETTINGS.reasoningEffort,
    },
  };
}

function createDownloadToken() {
  return randomBytes(24).toString("hex");
}

function buildHostedDebugSnapshotPayload({
  title = "",
  sourceTitle = "",
  language = "zh-CN",
  transcriptText = "",
  sourceContext = null,
  notesRes = null,
  draftRes = null,
  mergedStages = [],
  artifact = null,
  createdAt = null,
  downloadUrl = "",
} = {}) {
  return {
    generated_at: new Date().toISOString(),
    app: {
      name: "podcast-to-epub-beta-backend",
      version: config.runtimeVersion,
    },
    environment: {
      interface_language: null,
      content_language: language,
      entry_mode: "hosted_beta",
    },
    source_import: buildExportSourceInput({
      sourceContext,
      sourceTitleHint: sourceTitle || title,
      metadata: null,
    }),
    transcript_text: String(transcriptText || "").trim(),
    normalized_transcript: notesRes?.normalized_transcript || null,
    working_notes: notesRes?.working_notes || null,
    booklet_draft: draftRes?.booklet_draft || null,
    step_stages: {
      notes: Array.isArray(notesRes?.stages) ? notesRes.stages : [],
      draft: Array.isArray(draftRes?.stages) ? draftRes.stages : [],
      epub: Array.isArray(mergedStages) ? mergedStages : [],
    },
    artifact_summary: {
      type: "epub",
      file_name: String(artifact?.file_name || "").trim(),
      size_bytes: Number(artifact?.size_bytes || 0),
      created_at: createdAt || new Date().toISOString(),
      ...(downloadUrl ? { download_url: downloadUrl } : {}),
      ...(artifact?.job_id ? { job_id: artifact.job_id } : {}),
    },
  };
}

export function previewHostedPipelineIr({ transcriptText = "", title = "", sourceTitle = "", shownotesText = "" } = {}) {
  const sourceTitleHint = String(sourceTitle || title || "").trim();
  const normalizedTranscript = normalizeTranscriptInput(transcriptText, {
    titleHint: sourceTitleHint,
    shownotesText,
  });
  return {
    normalized_transcript: normalizedTranscript,
    speaker_registry: normalizedTranscript.speakerRegistry || [],
    dialogue_windows: normalizedTranscript.dialogueWindows || [],
  };
}

export async function createHostedBetaEpubFromTranscript(params, overrides = {}) {
  const settings = overrides.settings || createHostedSettings();
  const artifactsRoot = overrides.artifactsRoot || defaultArtifactsRoot;
  const debugRunsRoot = overrides.debugRunsRoot || path.join(artifactsRoot, "debug-runs");
  const publicBaseUrl = overrides.publicBaseUrl || config.publicBaseUrl;
  const debugCaptureEnabled =
    typeof overrides.debugCaptureEnabled === "boolean" ? overrides.debugCaptureEnabled : config.debugCaptureEnabled;
  const requestId = String(overrides.requestId || "").trim() || undefined;
  const logger = overrides.logger || logHostedEvent;
  const createWorkingNotesFromTranscriptImpl =
    overrides.createWorkingNotesFromTranscript || defaultCreateWorkingNotesFromTranscript;
  const createBookletDraftFromWorkingNotesImpl =
    overrides.createBookletDraftFromWorkingNotes || defaultCreateBookletDraftFromWorkingNotes;
  const createEpubFromBookletDraftImpl =
    overrides.createEpubFromBookletDraft || defaultCreateEpubFromBookletDraft;
  const title = String(params.title || "").trim() || "播客笔记";
  const sourceTitle = String(params.sourceTitle || "").trim() || title;
  const language = String(params.language || "").trim() || "zh-CN";
  const metadata = params.metadata || {};
  const sourceContext = params.sourceContext
    ? {
        sourceType: String(params.sourceContext.source_type || params.sourceContext.sourceType || "").trim() || "xiaoyuzhou_episode",
        canonicalEpisodeUrl: String(params.sourceContext.canonical_episode_url || params.sourceContext.canonicalEpisodeUrl || "").trim(),
        trustedTitle: String(params.sourceContext.trusted_title || params.sourceContext.trustedTitle || "").trim(),
        shownotesText: String(params.sourceContext.shownotes_text || params.sourceContext.shownotesText || "").trim(),
      }
    : null;

  logger("info", "hosted_generation_start", {
    request_id: requestId,
    title,
    source_title: sourceTitle,
    language,
    artifacts_root: artifactsRoot,
  });

  let notesRes;
  let draftRes;
  let epubRes;
  try {
    notesRes = await createWorkingNotesFromTranscriptImpl({
      settings,
      title,
      titleHint: title,
      sourceTitleHint: sourceTitle,
      language,
      transcriptText: params.transcriptText,
      sourceContext,
      metadata,
    });

    draftRes = await createBookletDraftFromWorkingNotesImpl({
      settings,
      title,
      titleHint: notesRes.working_notes?.title || title,
      sourceTitleHint: sourceTitle,
      language,
      workingNotes: notesRes.working_notes,
      normalizedTranscript: notesRes.normalized_transcript,
      metadata,
    });

    epubRes = await createEpubFromBookletDraftImpl({
      title: draftRes.booklet_draft?.title || notesRes.working_notes?.title || title,
      titleCandidates: {
        userTitle: title,
        sourceTitle,
      },
      language,
      normalizedTranscript: notesRes.normalized_transcript,
      workingNotes: notesRes.working_notes,
      bookletDraft: draftRes.booklet_draft,
      sourceImport: buildExportSourceInput({
        sourceContext,
        sourceTitleHint: sourceTitle,
        metadata,
      }),
      metadata,
    });
  } catch (error) {
    logger("error", "hosted_generation_failure", {
      request_id: requestId,
      title,
      error_message: error instanceof Error ? error.message : String(error),
      status: "failed",
    });
    throw error;
  }

  const fileName = epubRes.artifacts?.[0]?.file_name || `${epubRes.job_id}.epub`;
  const jobId = epubRes.job_id;
  const outputDir = path.join(artifactsRoot, jobId);
  const outputPath = path.join(outputDir, fileName);
  const blobBytes = Buffer.from(await epubRes.blob.arrayBuffer());
  const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString();
  const downloadToken = createDownloadToken();
  try {
    const cleanupSummary = await cleanupExpiredArtifacts({ artifactsRoot });
    if (cleanupSummary.deleted_count > 0) {
      logger("info", "artifact_cleanup", {
        request_id: requestId,
        deleted_count: cleanupSummary.deleted_count,
        deleted_job_ids: cleanupSummary.deleted_job_ids,
      });
    }
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(outputPath, blobBytes);
    await fs.writeFile(
      path.join(outputDir, ARTIFACT_METADATA_FILE),
      JSON.stringify(
        {
          file_name: fileName,
          expires_at: expiresAt,
          download_token: downloadToken,
        },
        null,
        2,
      ),
      "utf8",
    );
  } catch (error) {
    logger("error", "artifact_persist_failure", {
      request_id: requestId,
      job_id: jobId,
      file_name: fileName,
      artifact_path: outputPath,
      error_message: error instanceof Error ? error.message : String(error),
      status: "failed",
    });
    throw error;
  }

  logger("info", "artifact_persist_success", {
    request_id: requestId,
    job_id: jobId,
    file_name: fileName,
    artifact_path: outputPath,
    expires_at: expiresAt,
    size_bytes: blobBytes.byteLength,
    status: "succeeded",
  });

  logger("info", "hosted_generation_success", {
    request_id: requestId,
    job_id: jobId,
    file_name: fileName,
    status: "succeeded",
  });

  if (debugCaptureEnabled) {
    const artifact = {
      file_name: fileName,
      size_bytes: blobBytes.byteLength,
      job_id: jobId,
    };
    const downloadUrl = `${publicBaseUrl}/downloads/${jobId}/${encodeURIComponent(fileName)}?token=${downloadToken}`;
    const mergedStages = mergeStages([createHostedRuntimeStage({ title, sourceTitle, settings })], notesRes.stages, draftRes.stages, epubRes.stages);
    try {
      await writeDebugSnapshot(
        buildHostedDebugSnapshotPayload({
          title,
          sourceTitle,
          language,
          transcriptText: params.transcriptText,
          sourceContext,
          notesRes,
          draftRes,
          mergedStages,
          artifact: {
            ...artifact,
            download_url: downloadUrl,
          },
          createdAt: epubRes.created_at,
          downloadUrl,
        }),
        { debugRunsRoot },
      );
      logger("info", "hosted_debug_snapshot_persist_success", {
        request_id: requestId,
        job_id: jobId,
        status: "succeeded",
      });
    } catch (error) {
      logger("error", "hosted_debug_snapshot_persist_failure", {
        request_id: requestId,
        job_id: jobId,
        error_message: error instanceof Error ? error.message : String(error),
        status: "failed",
      });
    }
  }

  const mergedStages = mergeStages([createHostedRuntimeStage({ title, sourceTitle, settings })], notesRes.stages, draftRes.stages, epubRes.stages);
  const downloadUrl = `${publicBaseUrl}/downloads/${jobId}/${encodeURIComponent(fileName)}?token=${downloadToken}`;

  return {
    job_id: jobId,
    status: "succeeded",
    created_at: epubRes.created_at,
    artifacts: [
      {
        type: "epub",
        file_name: fileName,
        size_bytes: blobBytes.byteLength,
        expires_at: expiresAt,
        download_url: downloadUrl,
      },
    ],
    stages: mergedStages,
    traceability: {
      source_type: "transcript",
      source_ref: typeof metadata.episode_url === "string" ? metadata.episode_url : "internal://source-ref",
      generated_at: new Date().toISOString(),
      pipeline: "hosted_beta_v2_local_pipeline",
      runtime_version: config.runtimeVersion,
      runtime_environment: config.runtimeEnvironment,
    },
  };
}
