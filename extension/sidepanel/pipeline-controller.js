export function preparePipelineControllerRun({
  startStage = "notes",
  userTitle = "",
  currentTitle = "",
  preparePipelineRun,
  switchView,
  setTitle,
} = {}) {
  preparePipelineRun(startStage);
  switchView("pipeline");

  if (!userTitle && currentTitle) {
    setTitle(currentTitle);
  }
}

export function createLocalPipelineControllerCallbacks({
  renderNormalizedTranscript,
  renderWorkingNotes,
  renderBookletDraft,
  runtimeState,
  setTitle,
} = {}) {
  return {
    onNotesGenerated: ({ notesResponse, userTitle, currentSourceFingerprint }) => {
      renderNormalizedTranscript(notesResponse.normalized_transcript);
      runtimeState.setStepStagesFor("notes", notesResponse.stages || []);
      renderWorkingNotes(notesResponse.working_notes);
      runtimeState.setDerivedSourceFingerprint(currentSourceFingerprint);
      if (!userTitle && notesResponse.working_notes?.title) {
        setTitle(notesResponse.working_notes.title);
      }
    },
    onDraftGenerated: ({ draftResponse, userTitle }) => {
      runtimeState.setStepStagesFor("draft", draftResponse.stages || []);
      renderBookletDraft(draftResponse.booklet_draft);
      if (!userTitle && draftResponse.booklet_draft?.title) {
        setTitle(draftResponse.booklet_draft.title);
      }
    },
  };
}

export async function handlePipelineControllerError({
  error,
  isInputViewActive,
  renderInputError,
  getPreflightErrorActions,
  getFailedStepKey,
  finalizePipelineFailure,
  fallbackSettings,
} = {}) {
  if (isInputViewActive) {
    const message = error instanceof Error ? error.message : "流水线执行失败";
    renderInputError(message, {
      surface: "input",
      actions: getPreflightErrorActions(message),
    });
    return;
  }

  const failedStep = getFailedStepKey();
  await finalizePipelineFailure({
    error,
    failedStep,
    settings: fallbackSettings,
  });
}
