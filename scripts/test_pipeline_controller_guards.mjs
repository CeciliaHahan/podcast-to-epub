import assert from "node:assert/strict";

import {
  createLocalPipelineControllerCallbacks,
  handlePipelineControllerError,
  preparePipelineControllerRun,
} from "../extension/sidepanel/pipeline-controller.js";

{
  const calls = [];
  preparePipelineControllerRun({
    startStage: "draft",
    userTitle: "",
    currentTitle: "自动标题",
    preparePipelineRun: (stage) => calls.push(["prepare", stage]),
    switchView: (view) => calls.push(["view", view]),
    setTitle: (title) => calls.push(["title", title]),
  });
  assert.deepEqual(calls, [
    ["prepare", "draft"],
    ["view", "pipeline"],
    ["title", "自动标题"],
  ]);
}

{
  const calls = [];
  preparePipelineControllerRun({
    startStage: "notes",
    userTitle: "用户标题",
    currentTitle: "自动标题",
    preparePipelineRun: (stage) => calls.push(["prepare", stage]),
    switchView: (view) => calls.push(["view", view]),
    setTitle: (title) => calls.push(["title", title]),
  });
  assert.deepEqual(calls, [
    ["prepare", "notes"],
    ["view", "pipeline"],
  ]);
}

{
  const calls = [];
  const callbacks = createLocalPipelineControllerCallbacks({
    renderNormalizedTranscript: (value) => calls.push(["normalized", value]),
    renderWorkingNotes: (value) => calls.push(["notes", value]),
    renderBookletDraft: (value) => calls.push(["draft", value]),
    runtimeState: {
      setStepStagesFor: (stepKey, value) => calls.push([`${stepKey}Stages`, value]),
      setDerivedSourceFingerprint: (value) => calls.push(["fingerprint", value]),
    },
    setTitle: (value) => calls.push(["title", value]),
  });

  callbacks.onNotesGenerated({
    notesResponse: {
      normalized_transcript: { plainText: "normalized" },
      working_notes: { title: "Notes 标题" },
      stages: [{ stage: "notes" }],
    },
    userTitle: "",
    currentSourceFingerprint: "fp-1",
  });
  callbacks.onDraftGenerated({
    draftResponse: {
      booklet_draft: { title: "Draft 标题" },
      stages: [{ stage: "draft" }],
    },
    userTitle: "",
  });

  assert.deepEqual(calls, [
    ["normalized", { plainText: "normalized" }],
    ["notesStages", [{ stage: "notes" }]],
    ["notes", { title: "Notes 标题" }],
    ["fingerprint", "fp-1"],
    ["title", "Notes 标题"],
    ["draftStages", [{ stage: "draft" }]],
    ["draft", { title: "Draft 标题" }],
    ["title", "Draft 标题"],
  ]);
}

{
  const calls = [];
  const callbacks = createLocalPipelineControllerCallbacks({
    renderNormalizedTranscript: () => calls.push("normalized"),
    renderWorkingNotes: () => calls.push("notes"),
    renderBookletDraft: () => calls.push("draft"),
    runtimeState: {
      setStepStagesFor: (stepKey) => calls.push(`${stepKey}Stages`),
      setDerivedSourceFingerprint: () => calls.push("fingerprint"),
    },
    setTitle: () => calls.push("title"),
  });
  callbacks.onNotesGenerated({
    notesResponse: {
      normalized_transcript: {},
      working_notes: { title: "Notes 标题" },
      stages: [],
    },
    userTitle: "用户标题",
    currentSourceFingerprint: "fp-2",
  });
  callbacks.onDraftGenerated({
    draftResponse: {
      booklet_draft: { title: "Draft 标题" },
      stages: [],
    },
    userTitle: "用户标题",
  });
  assert.deepEqual(calls, [
    "normalized",
    "notesStages",
    "notes",
    "fingerprint",
    "draftStages",
    "draft",
  ]);
}

{
  const calls = [];
  await handlePipelineControllerError({
    error: new Error("缺少 transcript"),
    isInputViewActive: true,
    renderInputError: (message, options) => calls.push(["input", message, options.surface, options.actions]),
    getPreflightErrorActions: (message) => [`action:${message}`],
    getFailedStepKey: () => "draft",
    finalizePipelineFailure: async () => calls.push(["finalize"]),
    fallbackSettings: { launchMode: "local" },
  });
  assert.deepEqual(calls, [
    ["input", "缺少 transcript", "input", ["action:缺少 transcript"]],
  ]);
}

{
  const calls = [];
  const error = new Error("draft failed");
  await handlePipelineControllerError({
    error,
    isInputViewActive: false,
    renderInputError: () => calls.push(["input"]),
    getPreflightErrorActions: () => [],
    getFailedStepKey: () => "draft",
    finalizePipelineFailure: async (payload) => calls.push(["finalize", payload]),
    fallbackSettings: { launchMode: "hosted_beta" },
  });
  assert.deepEqual(calls, [
    ["finalize", {
      error,
      failedStep: "draft",
      settings: { launchMode: "hosted_beta" },
    }],
  ]);
}

console.log("pipeline controller guards: ok");
