import { buildExportSourceInput } from "../shared/pipeline/export-source.js";

function buildEpisodeMetadata(request = {}) {
  return {
    episode_url: request.sourceImport?.canonicalEpisodeUrl || request.sourceImport?.sourceUrl || request.episodeUrl,
  };
}

async function runNotesStage({
  settings,
  request,
  userTitle,
  getCurrentSourceFingerprint,
  applyTransitionPlan,
  derivePipelineTransitionPlan,
  createWorkingNotesFromTranscript,
  onNotesGenerated,
} = {}) {
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "notes_active" }));
  const notesResponse = await createWorkingNotesFromTranscript({
    settings,
    title: request.currentTitle,
    titleHint: request.titleHint,
    sourceTitleHint: request.sourceTitleHint,
    language: request.language,
    transcriptText: request.transcriptText,
    sourceContext: request.sourceContext,
    metadata: buildEpisodeMetadata(request),
  });
  onNotesGenerated({
    notesResponse,
    userTitle,
    currentSourceFingerprint: getCurrentSourceFingerprint(),
  });
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "notes_completed" }));
}

async function runDraftStage({
  settings,
  request,
  userTitle,
  getCurrentTitle,
  getLatestWorkingNotes,
  getLatestNormalizedTranscript,
  applyTransitionPlan,
  derivePipelineTransitionPlan,
  createBookletDraftFromWorkingNotes,
  onDraftGenerated,
} = {}) {
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "draft_active" }));
  const draftResponse = await createBookletDraftFromWorkingNotes({
    settings,
    title: getCurrentTitle(),
    titleHint: getLatestWorkingNotes()?.title || request.titleHint,
    sourceTitleHint: request.sourceTitleHint,
    language: request.language,
    workingNotes: getLatestWorkingNotes(),
    normalizedTranscript: getLatestNormalizedTranscript(),
    metadata: buildEpisodeMetadata(request),
  });
  onDraftGenerated({
    draftResponse,
    userTitle,
  });
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "draft_completed" }));
}

async function runEpubStage({
  request,
  getCurrentTitle,
  getLatestWorkingNotes,
  getLatestBookletDraft,
  getLatestNormalizedTranscript,
  applyTransitionPlan,
  derivePipelineTransitionPlan,
  createEpubFromBookletDraft,
  createObjectUrl,
  finalizePipelineSuccess,
} = {}) {
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "epub_active" }));
  const metadata = buildEpisodeMetadata(request);
  const epubResponse = await createEpubFromBookletDraft({
    title: getLatestBookletDraft()?.title || getLatestWorkingNotes()?.title || request.currentTitle || request.titleHint,
    titleCandidates: {
      userTitle: getCurrentTitle(),
      sourceTitle: request.sourceTitleHint,
    },
    language: request.language,
    normalizedTranscript: getLatestNormalizedTranscript(),
    workingNotes: getLatestWorkingNotes(),
    bookletDraft: getLatestBookletDraft(),
    sourceImport: buildExportSourceInput({
      sourceImport: request.sourceImport,
      sourceContext: request.sourceContext,
      sourceTitleHint: request.sourceTitleHint,
      metadata,
    }),
    metadata,
  });
  const objectUrl = createObjectUrl(epubResponse.blob);
  epubResponse.artifacts[0].download_url = objectUrl;
  await finalizePipelineSuccess({
    mode: "local",
    epubResponse,
    downloadUrl: objectUrl,
    transitionPhase: "epub_completed",
  });
}

export async function runHostedPipeline({
  settings,
  request,
  applyTransitionPlan,
  derivePipelineTransitionPlan,
  callHostedBetaEpubFromTranscript,
  finalizePipelineSuccess,
} = {}) {
  applyTransitionPlan(derivePipelineTransitionPlan({ phase: "hosted_active" }));
  const epubResponse = await callHostedBetaEpubFromTranscript({
    settings,
    title: request.currentTitle || request.titleHint,
    sourceTitle: request.sourceTitleHint,
    language: request.language,
    transcriptText: request.transcriptText,
    sourceContext: request.sourceContext,
    metadata: buildEpisodeMetadata(request),
  });
  await finalizePipelineSuccess({
    mode: "hosted",
    epubResponse,
    downloadUrl: typeof epubResponse.artifacts?.[0]?.download_url === "string" ? epubResponse.artifacts[0].download_url : "",
    transitionPhase: "hosted_completed",
    quotaSnapshot: epubResponse.quota ? epubResponse : null,
  });
}

export async function runLocalPipeline({
  startStage = "notes",
  settings,
  request,
  userTitle = "",
  getCurrentTitle,
  getCurrentSourceFingerprint,
  getLatestWorkingNotes,
  getLatestBookletDraft,
  getLatestNormalizedTranscript,
  applyTransitionPlan,
  derivePipelineTransitionPlan,
  setStepState,
  createWorkingNotesFromTranscript,
  createBookletDraftFromWorkingNotes,
  createEpubFromBookletDraft,
  onNotesGenerated,
  onDraftGenerated,
  createObjectUrl,
  finalizePipelineSuccess,
} = {}) {
  if (startStage === "notes") {
    await runNotesStage({
      settings,
      request,
      userTitle,
      getCurrentSourceFingerprint,
      applyTransitionPlan,
      derivePipelineTransitionPlan,
      createWorkingNotesFromTranscript,
      onNotesGenerated,
    });
  } else {
    setStepState("notes", "completed");
  }

  if (startStage === "notes" || startStage === "draft") {
    await runDraftStage({
      settings,
      request,
      userTitle,
      getCurrentTitle,
      getLatestWorkingNotes,
      getLatestNormalizedTranscript,
      applyTransitionPlan,
      derivePipelineTransitionPlan,
      createBookletDraftFromWorkingNotes,
      onDraftGenerated,
    });
  } else {
    setStepState("draft", "completed");
  }

  await runEpubStage({
    request,
    getCurrentTitle,
    getLatestWorkingNotes,
    getLatestBookletDraft,
    getLatestNormalizedTranscript,
    applyTransitionPlan,
    derivePipelineTransitionPlan,
    createEpubFromBookletDraft,
    createObjectUrl,
    finalizePipelineSuccess,
  });
}
