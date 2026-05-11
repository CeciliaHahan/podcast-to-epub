import assert from "node:assert/strict";

import { runHostedPipeline, runLocalPipeline } from "../extension/sidepanel/pipeline-runner.js";

{
  const calls = [];
  await runHostedPipeline({
    settings: { launchMode: "hosted_beta" },
    request: {
      currentTitle: "",
      titleHint: "自动标题",
      sourceTitleHint: "源标题",
      language: "zh-CN",
      transcriptText: "主持人：hello",
      episodeUrl: "https://example.com/ep/1",
      sourceImport: {
        sourceUrl: "https://www.xiaoyuzhoufm.com/episode/ep1",
        canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep1",
      },
      sourceContext: {
        sourceType: "xiaoyuzhou_episode",
        canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep1",
        trustedTitle: "导入标题",
        shownotesText: "shownotes",
      },
    },
    applyTransitionPlan: (plan) => calls.push(["plan", plan.phase]),
    derivePipelineTransitionPlan: ({ phase }) => ({ phase }),
    callHostedBetaEpubFromTranscript: async (payload) => {
      calls.push(["hosted", payload]);
      return {
        artifacts: [{ download_url: "https://example.com/file.epub" }],
        quota: { remaining_today: 4 },
      };
    },
    finalizePipelineSuccess: async (payload) => calls.push(["finalize", payload]),
  });
  assert.deepEqual(calls[0], ["plan", "hosted_active"]);
  assert.equal(calls[1][0], "hosted");
  assert.equal(calls[1][1].title, "自动标题");
  assert.equal(calls[1][1].sourceTitle, "源标题");
  assert.deepEqual(calls[1][1].sourceContext, {
    sourceType: "xiaoyuzhou_episode",
    canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep1",
    trustedTitle: "导入标题",
    shownotesText: "shownotes",
  });
  assert.deepEqual(calls[1][1].metadata, { episode_url: "https://www.xiaoyuzhoufm.com/episode/ep1" });
  assert.deepEqual(calls[2], ["finalize", {
    mode: "hosted",
    epubResponse: {
      artifacts: [{ download_url: "https://example.com/file.epub" }],
      quota: { remaining_today: 4 },
    },
    downloadUrl: "https://example.com/file.epub",
    transitionPhase: "hosted_completed",
    quotaSnapshot: {
      artifacts: [{ download_url: "https://example.com/file.epub" }],
      quota: { remaining_today: 4 },
    },
  }]);
}

{
  const calls = [];
  const state = {
    title: "初始标题",
    normalizedTranscript: null,
    workingNotes: null,
    bookletDraft: null,
  };

  await runLocalPipeline({
    startStage: "notes",
    settings: { launchMode: "local" },
    request: {
      currentTitle: "初始标题",
      titleHint: "自动标题",
      sourceTitleHint: "源标题",
      language: "zh-CN",
      transcriptText: "主持人：hello",
      episodeUrl: "https://example.com/ep/2",
      sourceImport: {
        sourceUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
        canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
      },
      sourceContext: {
        sourceType: "xiaoyuzhou_episode",
        canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
        trustedTitle: "导入标题 2",
        shownotesText: "导入 shownotes",
      },
    },
    userTitle: "",
    getCurrentTitle: () => state.title,
    getCurrentSourceFingerprint: () => "fingerprint-1",
    getLatestWorkingNotes: () => state.workingNotes,
    getLatestBookletDraft: () => state.bookletDraft,
    getLatestNormalizedTranscript: () => state.normalizedTranscript,
    applyTransitionPlan: (plan) => calls.push(["plan", plan.phase]),
    derivePipelineTransitionPlan: ({ phase }) => ({ phase }),
    setStepState: (stepKey, nextState) => calls.push(["setStepState", stepKey, nextState]),
    createWorkingNotesFromTranscript: async (payload) => {
      calls.push(["notes-request", payload.title, payload.titleHint, payload.sourceTitleHint, payload.sourceContext, payload.metadata]);
      return {
        normalized_transcript: { plainText: "normalized" },
        working_notes: { title: "Notes 标题" },
        stages: [{ stage: "notes" }],
      };
    },
    createBookletDraftFromWorkingNotes: async (payload) => {
      calls.push(["draft-request", payload.title, payload.titleHint, payload.workingNotes.title]);
      return {
        booklet_draft: { title: "Draft 标题" },
        stages: [{ stage: "draft" }],
      };
    },
    createEpubFromBookletDraft: async (payload) => {
      calls.push([
        "epub-request",
        payload.title,
        payload.titleCandidates.userTitle,
        payload.titleCandidates.sourceTitle,
        payload.sourceImport,
      ]);
      return {
        blob: { kind: "epub-blob" },
        artifacts: [{}],
      };
    },
    onNotesGenerated: ({ notesResponse, userTitle: shouldKeepUserTitle, currentSourceFingerprint }) => {
      state.normalizedTranscript = notesResponse.normalized_transcript;
      state.workingNotes = notesResponse.working_notes;
      calls.push(["notes-generated", shouldKeepUserTitle, currentSourceFingerprint]);
      if (!shouldKeepUserTitle) {
        state.title = notesResponse.working_notes.title;
      }
    },
    onDraftGenerated: ({ draftResponse, userTitle: shouldKeepUserTitle }) => {
      state.bookletDraft = draftResponse.booklet_draft;
      calls.push(["draft-generated", shouldKeepUserTitle]);
      if (!shouldKeepUserTitle) {
        state.title = draftResponse.booklet_draft.title;
      }
    },
    createObjectUrl: (blob) => {
      assert.deepEqual(blob, { kind: "epub-blob" });
      return "blob:local-epub";
    },
    finalizePipelineSuccess: async (payload) => calls.push(["finalize", payload]),
  });

  assert.deepEqual(calls.slice(0, 2), [
    ["plan", "notes_active"],
    ["notes-request", "初始标题", "自动标题", "源标题", {
      sourceType: "xiaoyuzhou_episode",
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
      trustedTitle: "导入标题 2",
      shownotesText: "导入 shownotes",
    }, { episode_url: "https://www.xiaoyuzhoufm.com/episode/ep2" }],
  ]);
  assert.deepEqual(calls[2], ["notes-generated", "", "fingerprint-1"]);
  assert.deepEqual(calls[3], ["plan", "notes_completed"]);
  assert.deepEqual(calls[4], ["plan", "draft_active"]);
  assert.deepEqual(calls[5], ["draft-request", "Notes 标题", "Notes 标题", "Notes 标题"]);
  assert.deepEqual(calls[6], ["draft-generated", ""]);
  assert.deepEqual(calls[7], ["plan", "draft_completed"]);
  assert.deepEqual(calls[8], ["plan", "epub_active"]);
  assert.deepEqual(calls[9], ["epub-request", "Draft 标题", "Draft 标题", "源标题", {
    sourceTitle: "导入标题 2",
    canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/ep2",
    shownotesText: "导入 shownotes",
    sourceType: "xiaoyuzhou_episode",
  }]);
  assert.deepEqual(calls[10], ["finalize", {
    mode: "local",
    epubResponse: {
      blob: { kind: "epub-blob" },
      artifacts: [{ download_url: "blob:local-epub" }],
    },
    downloadUrl: "blob:local-epub",
    transitionPhase: "epub_completed",
  }]);
}

{
  const calls = [];
  await runLocalPipeline({
    startStage: "epub",
    settings: { launchMode: "local" },
    request: {
      currentTitle: "恢复标题",
      titleHint: "自动标题",
      sourceTitleHint: "源标题",
      language: "zh-CN",
      transcriptText: "主持人：hello",
      episodeUrl: undefined,
      sourceImport: {
        sourceUrl: "https://www.xiaoyuzhoufm.com/episode/ep3",
      },
    },
    userTitle: "恢复标题",
    getCurrentTitle: () => "恢复标题",
    getCurrentSourceFingerprint: () => "fingerprint-2",
    getLatestWorkingNotes: () => ({ title: "已有 Notes" }),
    getLatestBookletDraft: () => ({ title: "已有 Draft" }),
    getLatestNormalizedTranscript: () => ({ plainText: "normalized" }),
    applyTransitionPlan: (plan) => calls.push(["plan", plan.phase]),
    derivePipelineTransitionPlan: ({ phase }) => ({ phase }),
    setStepState: (stepKey, nextState) => calls.push(["setStepState", stepKey, nextState]),
    createWorkingNotesFromTranscript: async () => {
      throw new Error("notes should not run");
    },
    createBookletDraftFromWorkingNotes: async () => {
      throw new Error("draft should not run");
    },
    createEpubFromBookletDraft: async (payload) => {
      calls.push(["epub-request", payload.title, payload.metadata]);
      return {
        blob: { kind: "resume-blob" },
        artifacts: [{}],
      };
    },
    onNotesGenerated: () => {
      throw new Error("notes callback should not run");
    },
    onDraftGenerated: () => {
      throw new Error("draft callback should not run");
    },
    createObjectUrl: () => "blob:resume-epub",
    finalizePipelineSuccess: async (payload) => calls.push(["finalize", payload.downloadUrl]),
  });
  assert.deepEqual(calls, [
    ["setStepState", "notes", "completed"],
    ["setStepState", "draft", "completed"],
    ["plan", "epub_active"],
    ["epub-request", "已有 Draft", { episode_url: "https://www.xiaoyuzhoufm.com/episode/ep3" }],
    ["finalize", "blob:resume-epub"],
  ]);
}

console.log("pipeline runner guards: ok");
