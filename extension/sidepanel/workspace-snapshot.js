import { buildSourceFingerprint, isDerivedStateStale } from "./pipeline-state.js";

export function buildWorkspaceSnapshot({
  entryMode = "transcript_ready",
  title = "",
  titleOverride = "",
  language = "zh-CN",
  episodeUrl = "",
  sourceImport = null,
  transcriptText = "",
  normalizedTranscript = null,
  workingNotes = null,
  bookletDraft = null,
  stepStages = { notes: [], draft: [], epub: [] },
  artifactSummary = null,
  derivedSourceFingerprint = null,
  savedAt = null,
} = {}) {
  return {
    entryMode,
    title,
    titleOverride,
    language,
    episodeUrl,
    sourceImport,
    transcriptText,
    normalizedTranscript,
    workingNotes,
    bookletDraft,
    stepStages,
    artifactSummary,
    derivedSourceFingerprint,
    ...(savedAt ? { savedAt } : {}),
  };
}

export function buildHistoryEntry({
  id,
  createdAt,
  pinned = false,
  sectionCount = 0,
  ...snapshot
} = {}) {
  return {
    id,
    createdAt,
    pinned,
    sectionCount,
    ...snapshot,
  };
}

export function normalizeArtifactSummary(artifactSummary) {
  if (!artifactSummary) {
    return null;
  }
  const normalized = {
    type: artifactSummary.type || "epub",
    file_name: String(artifactSummary.file_name || "").trim(),
    size_bytes: Number(artifactSummary.size_bytes || 0),
    created_at: artifactSummary.created_at || new Date().toISOString(),
  };
  const jobId = String(artifactSummary.job_id || "").trim();
  if (jobId) {
    normalized.job_id = jobId;
  }
  const downloadUrl = String(artifactSummary.download_url || "").trim();
  if (downloadUrl) {
    normalized.download_url = downloadUrl;
  }
  return normalized;
}

export function persistableArtifactSummary(artifactSummary) {
  const summary = normalizeArtifactSummary(artifactSummary);
  if (!summary?.file_name) {
    return null;
  }
  return {
    type: summary.type,
    file_name: summary.file_name,
    size_bytes: summary.size_bytes,
    created_at: summary.created_at,
    ...(summary.job_id ? { job_id: summary.job_id } : {}),
  };
}

export function buildArtifactSummary({ artifact = null, createdAt = null, downloadUrl = "", jobId = "" } = {}) {
  const summary = normalizeArtifactSummary({
    ...(artifact || {}),
    ...(createdAt ? { created_at: createdAt } : {}),
    ...(jobId ? { job_id: jobId } : {}),
  });
  if (!summary) {
    return null;
  }
  if (downloadUrl) {
    summary.download_url = String(downloadUrl);
  }
  return summary;
}

function normalizeStepStages(stepStages = {}) {
  return {
    notes: Array.isArray(stepStages?.notes) ? stepStages.notes : [],
    draft: Array.isArray(stepStages?.draft) ? stepStages.draft : [],
    epub: Array.isArray(stepStages?.epub) ? stepStages.epub : [],
  };
}

export function derivePipelineFailureState({ existingState = {} } = {}) {
  const normalizedExistingStepStages = normalizeStepStages(existingState.stepStages);
  return {
    normalizedTranscript: existingState.normalizedTranscript || null,
    workingNotes: existingState.workingNotes || null,
    bookletDraft: existingState.bookletDraft || null,
    stepStages: normalizedExistingStepStages,
    artifactSummary: existingState.artifactSummary || null,
    derivedSourceFingerprint: String(existingState.derivedSourceFingerprint || ""),
    shouldPersistWorkspace: true,
  };
}

export function derivePipelineCompletionState({
  mode = "local",
  existingState = {},
  epubResponse = {},
  currentSourceFingerprint = "",
  downloadUrl = "",
} = {}) {
  const normalizedExistingStepStages = normalizeStepStages(existingState.stepStages);
  const nextEpubStages = Array.isArray(epubResponse?.stages) ? epubResponse.stages : [];

  return {
    normalizedTranscript: mode === "hosted" ? null : existingState.normalizedTranscript || null,
    workingNotes: mode === "hosted" ? null : existingState.workingNotes || null,
    bookletDraft: mode === "hosted" ? null : existingState.bookletDraft || null,
    stepStages:
      mode === "hosted"
        ? {
            notes: [],
            draft: [],
            epub: nextEpubStages,
          }
        : {
            ...normalizedExistingStepStages,
            epub: nextEpubStages,
          },
    artifactSummary: buildArtifactSummary({
      artifact: epubResponse?.artifacts?.[0] || null,
      createdAt: epubResponse?.created_at || null,
      downloadUrl,
      jobId: epubResponse?.job_id || "",
    }),
    derivedSourceFingerprint: currentSourceFingerprint || String(existingState.derivedSourceFingerprint || ""),
  };
}

export function deriveDebugCaptureState({
  mode = "local",
  existingState = {},
  completionState = {},
} = {}) {
  const normalizedCompletionStepStages = normalizeStepStages(completionState.stepStages);
  const normalizedExistingStepStages = normalizeStepStages(existingState.stepStages);

  return {
    normalizedTranscript:
      mode === "hosted"
        ? existingState.normalizedTranscript || null
        : completionState.normalizedTranscript || existingState.normalizedTranscript || null,
    workingNotes:
      mode === "hosted"
        ? existingState.workingNotes || null
        : completionState.workingNotes || existingState.workingNotes || null,
    bookletDraft:
      mode === "hosted"
        ? existingState.bookletDraft || null
        : completionState.bookletDraft || existingState.bookletDraft || null,
    stepStages:
      completionState?.stepStages
        ? normalizedCompletionStepStages
        : normalizedExistingStepStages,
    artifactSummary: completionState.artifactSummary || existingState.artifactSummary || null,
    derivedSourceFingerprint: String(
      completionState.derivedSourceFingerprint || existingState.derivedSourceFingerprint || "",
    ),
  };
}

function readSnapshotTranscriptText(snapshotLike = {}) {
  return String(snapshotLike.transcriptText || snapshotLike.transcriptPreview || "");
}

function resolveRestoredEntryMode(snapshotLike = {}, { transcriptText = "", artifactSummary = null } = {}) {
  const hasTranscript = Boolean(String(transcriptText || "").trim());
  if (artifactSummary || hasTranscript) {
    return "transcript_ready";
  }
  if (snapshotLike.entryMode === "transcript_missing" || snapshotLike.entryMode === "transcript_ready") {
    return snapshotLike.entryMode;
  }
  const hasSourceProgress = Boolean(
    String(snapshotLike.episodeUrl || "").trim() ||
      snapshotLike.sourceImport,
  );
  if (hasSourceProgress && !hasTranscript) {
    return "transcript_missing";
  }
  return "transcript_ready";
}

export function deriveRestoredWorkspaceState(snapshotLike = {}) {
  const transcriptText = readSnapshotTranscriptText(snapshotLike);
  const episodeUrl = String(snapshotLike.episodeUrl || "");
  const sourceImport = snapshotLike.sourceImport || null;
  const currentSourceFingerprint = buildSourceFingerprint({
    transcriptText,
    episodeUrl,
    sourceImport,
  });
  const derivedSourceFingerprint =
    typeof snapshotLike.derivedSourceFingerprint === "string" && snapshotLike.derivedSourceFingerprint.trim()
      ? snapshotLike.derivedSourceFingerprint
      : currentSourceFingerprint;
  const artifactSummary = normalizeArtifactSummary(snapshotLike.artifactSummary);
  const entryMode = resolveRestoredEntryMode(snapshotLike, {
    transcriptText,
    artifactSummary,
  });

  return {
    form: {
      entryMode,
      titleOverride: String(snapshotLike.titleOverride || ""),
      displayTitle: String(snapshotLike.title || ""),
      language: String(snapshotLike.language || "zh-CN"),
      episodeUrl,
      sourceImport,
      transcriptText,
    },
    pipeline: {
      normalizedTranscript: snapshotLike.normalizedTranscript || null,
      workingNotes: snapshotLike.workingNotes || null,
      bookletDraft: snapshotLike.bookletDraft || null,
      stepStages: snapshotLike.stepStages || null,
      artifactSummary,
    },
    currentSourceFingerprint,
    derivedSourceFingerprint,
    isStale: isDerivedStateStale({
      currentSourceFingerprint,
      derivedSourceFingerprint,
    }),
    hasRestorablePipelineState: Boolean(
      artifactSummary ||
        snapshotLike.bookletDraft ||
        snapshotLike.workingNotes ||
        snapshotLike.normalizedTranscript
    ),
  };
}

export function deriveWorkspaceReopenMode(snapshotLike = {}) {
  if (!snapshotLike || typeof snapshotLike !== "object") {
    return "idle";
  }
  const artifactSummary = normalizeArtifactSummary(snapshotLike.artifactSummary);
  if (artifactSummary) {
    return "start_over";
  }
  const restored = deriveRestoredWorkspaceState(snapshotLike);
  const hasFormProgress = Boolean(
    String(restored.form.episodeUrl || "").trim() ||
      String(restored.form.transcriptText || "").trim() ||
      restored.form.sourceImport ||
      String(restored.form.titleOverride || "").trim(),
  );
  if (hasFormProgress || restored.hasRestorablePipelineState) {
    return "resume";
  }
  return "idle";
}
