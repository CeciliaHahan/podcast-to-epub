import assert from "node:assert/strict";

import {
  buildSourceFingerprint,
  derivePipelineTransitionPlan,
  isDerivedStateStale,
  resolveRunTitleState,
} from "../extension/sidepanel/pipeline-state.js";
import {
  buildArtifactSummary,
  deriveDebugCaptureState,
  derivePipelineCompletionState,
  derivePipelineFailureState,
  deriveWorkspaceReopenMode,
  deriveRestoredWorkspaceState,
  persistableArtifactSummary,
} from "../extension/sidepanel/workspace-snapshot.js";

{
  const freshRun = resolveRunTitleState({
    startStage: "notes",
    userTitle: "",
    generatedTitle: "流行文化中的保守转向",
    latestDraftTitle: "《茁壮》的诞生：真实情绪是创作的第一动力",
    latestWorkingNotesTitle: "《茁壮》的诞生：真实情绪是创作的第一动力",
  });
  assert.equal(freshRun.currentTitle, "流行文化中的保守转向");
  assert.equal(freshRun.titleHint, "流行文化中的保守转向");
}

{
  const resumedRun = resolveRunTitleState({
    startStage: "draft",
    userTitle: "",
    generatedTitle: "流行文化中的保守转向",
    latestDraftTitle: "上一轮 Draft 标题",
    latestWorkingNotesTitle: "上一轮 Notes 标题",
  });
  assert.equal(resumedRun.currentTitle, "上一轮 Draft 标题");
  assert.equal(resumedRun.titleHint, "上一轮 Draft 标题");
}

{
  const plan = derivePipelineTransitionPlan({ phase: "prepare_draft" });
  assert.deepEqual(plan.progress, {
    status: "处理中",
    stage: "准备重新生成电子书草稿",
    percentage: 40,
  });
  assert.equal(plan.steps.notes.state, "completed");
  assert.equal(plan.steps.draft.state, "");
  assert.equal(plan.steps.epub.statusText, "等待中");
}

{
  const plan = derivePipelineTransitionPlan({ phase: "hosted_active" });
  assert.equal(plan.steps.notes.statusText, "服务端一步生成");
  assert.equal(plan.steps.notes.canView, false);
  assert.equal(plan.steps.draft.canView, false);
  assert.equal(plan.steps.epub.state, "active");
  assert.deepEqual(plan.progress, {
    status: "处理中",
    stage: "托管生成中",
    percentage: 55,
  });
}

{
  const plan = derivePipelineTransitionPlan({ phase: "pipeline_failed", failedStep: "draft" });
  assert.equal(plan.steps.draft.state, "error");
  assert.deepEqual(plan.progress, {
    status: "失败",
    stage: "遇到错误",
    percentage: 0,
  });
}

{
  const normalized = buildSourceFingerprint({
    transcriptText: "主持人：hello\n嘉宾：world\n",
    episodeUrl: " https://example.com/ep/1 ",
    sourceImport: {
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "示例标题",
      shownotesText: "第一行\n第二行",
    },
  });
  const equivalent = buildSourceFingerprint({
    transcriptText: "主持人：hello\n嘉宾：world",
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      sourceUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "示例标题",
      shownotesText: "第一行\n第二行",
    },
  });
  const changed = buildSourceFingerprint({
    transcriptText: "主持人：hello\n嘉宾：new world",
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      sourceUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "示例标题",
      shownotesText: "第一行\n第二行",
    },
  });
  const changedSourceContext = buildSourceFingerprint({
    transcriptText: "主持人：hello\n嘉宾：world",
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      sourceUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "另一个标题",
      shownotesText: "第一行\n第二行",
    },
  });
  assert.equal(normalized, equivalent);
  assert.equal(isDerivedStateStale({ currentSourceFingerprint: equivalent, derivedSourceFingerprint: normalized }), false);
  assert.equal(isDerivedStateStale({ currentSourceFingerprint: changed, derivedSourceFingerprint: normalized }), true);
  assert.equal(isDerivedStateStale({ currentSourceFingerprint: changedSourceContext, derivedSourceFingerprint: normalized }), true);
  assert.equal(isDerivedStateStale({ currentSourceFingerprint: changed, derivedSourceFingerprint: "" }), false);
}

{
  const restored = deriveRestoredWorkspaceState({
    entryMode: "transcript_missing",
    title: "历史记录标题",
    titleOverride: "手动标题",
    language: "en",
    episodeUrl: " https://example.com/ep/42 ",
    sourceImport: {
      sourceUrl: "https://www.xiaoyuzhoufm.com/episode/42",
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/42",
      sourceTitle: "导入标题",
      shownotesText: "shownotes",
    },
    transcriptPreview: "Host: hello\nGuest: world",
    artifactSummary: {
      file_name: "history.epub",
      size_bytes: "128",
    },
  });
  assert.equal(restored.form.entryMode, "transcript_ready");
  assert.equal(restored.form.titleOverride, "手动标题");
  assert.equal(restored.form.displayTitle, "历史记录标题");
  assert.equal(restored.form.language, "en");
  assert.equal(restored.form.transcriptText, "Host: hello\nGuest: world");
  assert.equal(restored.form.sourceImport.sourceTitle, "导入标题");
  assert.equal(restored.pipeline.artifactSummary.file_name, "history.epub");
  assert.equal(restored.pipeline.artifactSummary.size_bytes, 128);
  assert.equal(restored.hasRestorablePipelineState, true);
  assert.equal(restored.isStale, false);
  assert.equal(
    restored.derivedSourceFingerprint,
    buildSourceFingerprint({
      transcriptText: "Host: hello\nGuest: world",
      episodeUrl: " https://example.com/ep/42 ",
      sourceImport: {
        sourceUrl: "https://www.xiaoyuzhoufm.com/episode/42",
        canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/42",
        sourceTitle: "导入标题",
        shownotesText: "shownotes",
      },
    }),
  );
}

{
  const restored = deriveRestoredWorkspaceState({
    entryMode: "transcript_ready",
    title: "历史记录标题",
    transcriptText: "Host: hello",
  });
  assert.equal(restored.form.titleOverride, "");
  assert.equal(restored.form.displayTitle, "历史记录标题");
}

{
  const restored = deriveRestoredWorkspaceState({
    transcriptText: "主持人：hello",
    episodeUrl: "https://example.com/ep/1",
    derivedSourceFingerprint: "transcript:old:url:old",
  });
  assert.equal(restored.isStale, true);
}

{
  const restored = deriveRestoredWorkspaceState({
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "导入标题",
    },
  });
  assert.equal(restored.form.entryMode, "transcript_missing");
}

{
  const restored = deriveRestoredWorkspaceState({
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "导入标题",
    },
    transcriptText: "主持人：hello",
  });
  assert.equal(restored.form.entryMode, "transcript_ready");
}

{
  const restored = deriveRestoredWorkspaceState({
    entryMode: "transcript_missing",
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "导入标题",
    },
    transcriptText: "主持人：hello",
  });
  assert.equal(restored.form.entryMode, "transcript_ready");
}

{
  const restored = deriveRestoredWorkspaceState({
    episodeUrl: "https://example.com/ep/1",
    artifactSummary: {
      file_name: "done.epub",
    },
  });
  assert.equal(restored.form.entryMode, "transcript_ready");
}

{
  assert.equal(deriveWorkspaceReopenMode(null), "idle");
}

{
  const reopenMode = deriveWorkspaceReopenMode({
    entryMode: "transcript_missing",
    episodeUrl: "https://example.com/ep/1",
    sourceImport: {
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/1",
      sourceTitle: "导入标题",
    },
  });
  assert.equal(reopenMode, "resume");
}

{
  const reopenMode = deriveWorkspaceReopenMode({
    entryMode: "transcript_ready",
    transcriptText: "主持人：hello",
    workingNotes: { title: "notes" },
  });
  assert.equal(reopenMode, "resume");
}

{
  const reopenMode = deriveWorkspaceReopenMode({
    entryMode: "transcript_ready",
    transcriptText: "主持人：hello",
    artifactSummary: {
      file_name: "done.epub",
    },
  });
  assert.equal(reopenMode, "start_over");
}

{
  const summary = buildArtifactSummary({
    artifact: {
      file_name: "run.epub",
      size_bytes: 256,
    },
    createdAt: "2026-03-26T09:00:00.000Z",
    downloadUrl: "blob:test-download",
    jobId: "run_test_123",
  });
  assert.equal(summary.file_name, "run.epub");
  assert.equal(summary.size_bytes, 256);
  assert.equal(summary.created_at, "2026-03-26T09:00:00.000Z");
  assert.equal(summary.download_url, "blob:test-download");
  assert.equal(summary.job_id, "run_test_123");
}

{
  const completion = derivePipelineCompletionState({
    mode: "hosted",
    existingState: {
      normalizedTranscript: { plainText: "old" },
      workingNotes: { title: "old notes" },
      bookletDraft: { title: "old draft" },
      stepStages: { notes: ["old"], draft: ["old"], epub: [] },
      derivedSourceFingerprint: "old-fingerprint",
    },
    epubResponse: {
      created_at: "2026-03-26T09:00:00.000Z",
      stages: [{ stage: "epub" }],
      artifacts: [{ file_name: "hosted.epub", size_bytes: 512 }],
    },
    currentSourceFingerprint: "new-fingerprint",
    downloadUrl: "https://example.com/hosted.epub",
  });
  assert.equal(completion.normalizedTranscript, null);
  assert.equal(completion.workingNotes, null);
  assert.equal(completion.bookletDraft, null);
  assert.deepEqual(completion.stepStages, {
    notes: [],
    draft: [],
    epub: [{ stage: "epub" }],
  });
  assert.equal(completion.artifactSummary.file_name, "hosted.epub");
  assert.equal(completion.artifactSummary.download_url, "https://example.com/hosted.epub");
  assert.equal(completion.derivedSourceFingerprint, "new-fingerprint");
}

{
  const debugCapture = deriveDebugCaptureState({
    mode: "hosted",
    existingState: {
      normalizedTranscript: { plainText: "normalized" },
      workingNotes: { title: "notes" },
      bookletDraft: { title: "draft" },
      stepStages: { notes: [{ stage: "notes" }], draft: [{ stage: "draft" }], epub: [] },
      derivedSourceFingerprint: "old-fingerprint",
    },
    completionState: {
      normalizedTranscript: null,
      workingNotes: null,
      bookletDraft: null,
      stepStages: { notes: [], draft: [], epub: [{ stage: "epub" }] },
      artifactSummary: {
        file_name: "hosted.epub",
        size_bytes: 512,
        job_id: "run_hosted_123",
      },
      derivedSourceFingerprint: "new-fingerprint",
    },
  });
  assert.equal(debugCapture.normalizedTranscript.plainText, "normalized");
  assert.equal(debugCapture.workingNotes.title, "notes");
  assert.equal(debugCapture.bookletDraft.title, "draft");
  assert.deepEqual(debugCapture.stepStages, {
    notes: [],
    draft: [],
    epub: [{ stage: "epub" }],
  });
  assert.equal(debugCapture.artifactSummary.file_name, "hosted.epub");
  assert.equal(debugCapture.artifactSummary.job_id, "run_hosted_123");
  assert.equal(debugCapture.derivedSourceFingerprint, "new-fingerprint");
}

{
  const completion = derivePipelineCompletionState({
    mode: "local",
    existingState: {
      normalizedTranscript: { plainText: "normalized" },
      workingNotes: { title: "notes" },
      bookletDraft: { title: "draft" },
      stepStages: { notes: [{ stage: "notes" }], draft: [{ stage: "draft" }], epub: [] },
      derivedSourceFingerprint: "old-fingerprint",
    },
    epubResponse: {
      created_at: "2026-03-26T10:00:00.000Z",
      stages: [{ stage: "epub" }],
      artifacts: [{ file_name: "local.epub", size_bytes: 1024 }],
    },
    currentSourceFingerprint: "local-fingerprint",
    downloadUrl: "blob:local-epub",
  });
  assert.equal(completion.normalizedTranscript.plainText, "normalized");
  assert.equal(completion.workingNotes.title, "notes");
  assert.equal(completion.bookletDraft.title, "draft");
  assert.deepEqual(completion.stepStages, {
    notes: [{ stage: "notes" }],
    draft: [{ stage: "draft" }],
    epub: [{ stage: "epub" }],
  });
  assert.equal(completion.artifactSummary.file_name, "local.epub");
  assert.equal(completion.artifactSummary.download_url, "blob:local-epub");
  assert.equal(completion.derivedSourceFingerprint, "local-fingerprint");
}

{
  const failure = derivePipelineFailureState({
    existingState: {
      normalizedTranscript: { plainText: "normalized" },
      workingNotes: { title: "notes" },
      bookletDraft: { title: "draft" },
      stepStages: { notes: [{ stage: "notes" }], draft: [{ stage: "draft" }], epub: [] },
      artifactSummary: { file_name: "run.epub", size_bytes: 256 },
      derivedSourceFingerprint: "keep-fingerprint",
    },
  });
  assert.equal(failure.normalizedTranscript.plainText, "normalized");
  assert.equal(failure.workingNotes.title, "notes");
  assert.equal(failure.bookletDraft.title, "draft");
  assert.deepEqual(failure.stepStages, {
    notes: [{ stage: "notes" }],
    draft: [{ stage: "draft" }],
    epub: [],
  });
  assert.deepEqual(failure.artifactSummary, { file_name: "run.epub", size_bytes: 256 });
  assert.equal(failure.derivedSourceFingerprint, "keep-fingerprint");
  assert.equal(failure.shouldPersistWorkspace, true);
}

{
  const artifact = persistableArtifactSummary({
    file_name: "run.epub",
    size_bytes: 256,
    download_url: "blob:session-only",
    job_id: "run_test_123",
  });
  assert.equal(artifact.type, "epub");
  assert.equal(artifact.file_name, "run.epub");
  assert.equal(artifact.size_bytes, 256);
  assert.equal("download_url" in artifact, false);
  assert.equal(artifact.job_id, "run_test_123");
  assert.ok(Number.isFinite(Date.parse(artifact.created_at)));
}

console.log("workspace state guards: ok");
