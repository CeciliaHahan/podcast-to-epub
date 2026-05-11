import assert from "node:assert/strict";

import { createPipelineRuntimeState } from "../extension/sidepanel/pipeline-runtime-state.js";

{
  const runtimeState = createPipelineRuntimeState();
  assert.deepEqual(runtimeState.read(), {
    normalizedTranscript: null,
    workingNotes: null,
    bookletDraft: null,
    stepStages: { notes: [], draft: [], epub: [] },
    artifactSummary: null,
    derivedSourceFingerprint: "",
  });
  assert.equal(runtimeState.hasDerivedState(), false);
}

{
  const runtimeState = createPipelineRuntimeState();
  runtimeState.setNormalizedTranscript({ plainText: "normalized" });
  runtimeState.setWorkingNotes({ title: "Notes 标题" });
  runtimeState.setBookletDraft({ title: "Draft 标题" });
  runtimeState.setStepStagesFor("notes", [{ stage: "notes" }]);
  runtimeState.setStepStagesFor("draft", [{ stage: "draft" }]);
  runtimeState.setArtifactSummary({ file_name: "run.epub" });
  runtimeState.setDerivedSourceFingerprint("fp-1");

  assert.equal(runtimeState.hasDerivedState(), true);
  assert.deepEqual(runtimeState.getDerivedTitles(), ["Draft 标题", "Notes 标题"]);
  assert.deepEqual(runtimeState.getStepStages(), {
    notes: [{ stage: "notes" }],
    draft: [{ stage: "draft" }],
    epub: [],
  });
  assert.equal(runtimeState.getArtifactSummary().file_name, "run.epub");
  assert.equal(runtimeState.getDerivedSourceFingerprint(), "fp-1");
}

{
  const runtimeState = createPipelineRuntimeState({
    normalizedTranscript: { plainText: "normalized" },
    workingNotes: { title: "Notes 标题" },
    bookletDraft: { title: "Draft 标题" },
    stepStages: {
      notes: [{ stage: "notes" }],
      draft: [{ stage: "draft" }],
      epub: [{ stage: "epub" }],
    },
    artifactSummary: { file_name: "run.epub" },
    derivedSourceFingerprint: "fp-2",
  });

  runtimeState.clearDraftAndEpubOutputs();
  assert.deepEqual(runtimeState.read(), {
    normalizedTranscript: { plainText: "normalized" },
    workingNotes: { title: "Notes 标题" },
    bookletDraft: null,
    stepStages: {
      notes: [{ stage: "notes" }],
      draft: [],
      epub: [],
    },
    artifactSummary: null,
    derivedSourceFingerprint: "fp-2",
  });

  runtimeState.setArtifactSummary({ file_name: "rerun.epub" });
  runtimeState.setStepStagesFor("epub", [{ stage: "epub" }]);
  runtimeState.clearEpubOutputs();
  assert.deepEqual(runtimeState.read(), {
    normalizedTranscript: { plainText: "normalized" },
    workingNotes: { title: "Notes 标题" },
    bookletDraft: null,
    stepStages: {
      notes: [{ stage: "notes" }],
      draft: [],
      epub: [],
    },
    artifactSummary: null,
    derivedSourceFingerprint: "fp-2",
  });
}

{
  const runtimeState = createPipelineRuntimeState({
    normalizedTranscript: { plainText: "normalized" },
    workingNotes: { title: "Notes 标题" },
    bookletDraft: { title: "Draft 标题" },
    stepStages: {
      notes: [{ stage: "notes" }],
      draft: [{ stage: "draft" }],
      epub: [{ stage: "epub" }],
    },
    artifactSummary: { file_name: "run.epub" },
    derivedSourceFingerprint: "fp-3",
  });

  runtimeState.reset();
  assert.deepEqual(runtimeState.read(), {
    normalizedTranscript: null,
    workingNotes: null,
    bookletDraft: null,
    stepStages: { notes: [], draft: [], epub: [] },
    artifactSummary: null,
    derivedSourceFingerprint: "",
  });
}

console.log("pipeline runtime state guards: ok");
