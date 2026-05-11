export function applyRestoredSnapshot({
  snapshotLike,
  restoreArtifactSummaryMode = "ifPresent",
  deriveRestoredWorkspaceState,
  setFormState,
  renderNormalizedTranscript,
  renderWorkingNotes,
  renderBookletDraft,
  runtimeState,
} = {}) {
  const restored = deriveRestoredWorkspaceState(snapshotLike);

  setFormState(restored.form);

  if (restored.pipeline.normalizedTranscript) {
    renderNormalizedTranscript(restored.pipeline.normalizedTranscript);
  }
  if (restored.pipeline.stepStages) {
    runtimeState.setStepStages(restored.pipeline.stepStages);
  }
  if (restored.pipeline.workingNotes) {
    renderWorkingNotes(restored.pipeline.workingNotes);
  }
  if (restored.pipeline.bookletDraft) {
    renderBookletDraft(restored.pipeline.bookletDraft);
  }
  if (restoreArtifactSummaryMode === "always" || restored.pipeline.artifactSummary) {
    runtimeState.setArtifactSummary(restored.pipeline.artifactSummary);
  }
  runtimeState.setDerivedSourceFingerprint(restored.derivedSourceFingerprint);

  return restored;
}

export async function restoreHistoryEntryToWorkspace({
  entry,
  closeAllModals,
  clearError,
  resetDerivedPipelineState,
  applyRestoredSnapshot,
  switchView,
  applyRestoredPipelineUi,
  persistWorkspace,
} = {}) {
  closeAllModals();
  clearError();
  resetDerivedPipelineState({ progressStage: "-", progressStatus: "待命", progressValue: 0 });

  const restored = applyRestoredSnapshot(entry, { restoreArtifactSummaryMode: "always" });
  if (restored.isStale) {
    resetDerivedPipelineState({ progressStage: "检测到旧结果与当前源不一致", progressStatus: "待命", progressValue: 0 });
    switchView("input");
    await persistWorkspace();
    return { restored, didRestorePipelineUi: false };
  }

  applyRestoredPipelineUi(entry, { sourceKind: "history" });
  await persistWorkspace();
  return { restored, didRestorePipelineUi: true };
}
