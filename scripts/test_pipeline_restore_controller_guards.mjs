import assert from "node:assert/strict";

import {
  applyRestoredSnapshot,
  restoreHistoryEntryToWorkspace,
} from "../extension/sidepanel/pipeline-restore-controller.js";

{
  const calls = [];
  const restored = applyRestoredSnapshot({
    snapshotLike: { id: "entry-1" },
    restoreArtifactSummaryMode: "always",
    deriveRestoredWorkspaceState: () => ({
      form: {
        titleOverride: "手动标题",
        displayTitle: "标题",
        language: "zh-CN",
        episodeUrl: "https://example.com/ep/1",
        sourceImport: { sourceTitle: "来源标题" },
        transcriptText: "主持人：hello",
      },
      pipeline: {
        normalizedTranscript: { plainText: "normalized" },
        workingNotes: { title: "notes" },
        bookletDraft: { title: "draft" },
        stepStages: { notes: [1], draft: [2], epub: [3] },
        artifactSummary: { file_name: "run.epub" },
      },
      derivedSourceFingerprint: "fp-1",
      isStale: false,
    }),
    setFormState: (value) => calls.push(["form", value]),
    renderNormalizedTranscript: (value) => calls.push(["normalized", value]),
    renderWorkingNotes: (value) => calls.push(["notes", value]),
    renderBookletDraft: (value) => calls.push(["draft", value]),
    runtimeState: {
      setStepStages: (value) => calls.push(["stages", value]),
      setArtifactSummary: (value) => calls.push(["artifact", value]),
      setDerivedSourceFingerprint: (value) => calls.push(["fingerprint", value]),
    },
  });
  assert.equal(restored.derivedSourceFingerprint, "fp-1");
  assert.deepEqual(calls, [
    ["form", {
      titleOverride: "手动标题",
      displayTitle: "标题",
      language: "zh-CN",
      episodeUrl: "https://example.com/ep/1",
      sourceImport: { sourceTitle: "来源标题" },
      transcriptText: "主持人：hello",
    }],
    ["normalized", { plainText: "normalized" }],
    ["stages", { notes: [1], draft: [2], epub: [3] }],
    ["notes", { title: "notes" }],
    ["draft", { title: "draft" }],
    ["artifact", { file_name: "run.epub" }],
    ["fingerprint", "fp-1"],
  ]);
}

{
  const calls = [];
  applyRestoredSnapshot({
    snapshotLike: { id: "entry-2" },
    restoreArtifactSummaryMode: "ifPresent",
    deriveRestoredWorkspaceState: () => ({
      form: {
        titleOverride: "",
        displayTitle: "",
        language: "zh-CN",
        episodeUrl: "",
        sourceImport: null,
        transcriptText: "",
      },
      pipeline: {
        normalizedTranscript: null,
        workingNotes: null,
        bookletDraft: null,
        stepStages: null,
        artifactSummary: null,
      },
      derivedSourceFingerprint: "",
      isStale: false,
    }),
    setFormState: (value) => calls.push(["form", value]),
    renderNormalizedTranscript: () => calls.push(["normalized"]),
    renderWorkingNotes: () => calls.push(["notes"]),
    renderBookletDraft: () => calls.push(["draft"]),
    runtimeState: {
      setStepStages: () => calls.push(["stages"]),
      setArtifactSummary: () => calls.push(["artifact"]),
      setDerivedSourceFingerprint: (value) => calls.push(["fingerprint", value]),
    },
  });
  assert.deepEqual(calls, [
    ["form", {
      titleOverride: "",
      displayTitle: "",
      language: "zh-CN",
      episodeUrl: "",
      sourceImport: null,
      transcriptText: "",
    }],
    ["fingerprint", ""],
  ]);
}

{
  const calls = [];
  const result = await restoreHistoryEntryToWorkspace({
    entry: { id: "history-1" },
    closeAllModals: () => calls.push("close"),
    clearError: () => calls.push("clear"),
    resetDerivedPipelineState: (value) => calls.push(["reset", value]),
    applyRestoredSnapshot: (entry, options) => {
      calls.push(["apply", entry, options]);
      return { isStale: false };
    },
    switchView: (value) => calls.push(["view", value]),
    applyRestoredPipelineUi: (entry, options) => calls.push(["ui", entry, options]),
    persistWorkspace: async () => calls.push("persist"),
  });
  assert.deepEqual(result, {
    restored: { isStale: false },
    didRestorePipelineUi: true,
  });
  assert.deepEqual(calls, [
    "close",
    "clear",
    ["reset", { progressStage: "-", progressStatus: "待命", progressValue: 0 }],
    ["apply", { id: "history-1" }, { restoreArtifactSummaryMode: "always" }],
    ["ui", { id: "history-1" }, { sourceKind: "history" }],
    "persist",
  ]);
}

{
  const calls = [];
  const result = await restoreHistoryEntryToWorkspace({
    entry: { id: "history-2" },
    closeAllModals: () => calls.push("close"),
    clearError: () => calls.push("clear"),
    resetDerivedPipelineState: (value) => calls.push(["reset", value]),
    applyRestoredSnapshot: () => ({ isStale: true }),
    switchView: (value) => calls.push(["view", value]),
    applyRestoredPipelineUi: () => calls.push("ui"),
    persistWorkspace: async () => calls.push("persist"),
  });
  assert.deepEqual(result, {
    restored: { isStale: true },
    didRestorePipelineUi: false,
  });
  assert.deepEqual(calls, [
    "close",
    "clear",
    ["reset", { progressStage: "-", progressStatus: "待命", progressValue: 0 }],
    ["reset", { progressStage: "检测到旧结果与当前源不一致", progressStatus: "待命", progressValue: 0 }],
    ["view", "input"],
    "persist",
  ]);
}

console.log("pipeline restore controller guards: ok");
