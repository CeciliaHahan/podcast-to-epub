import assert from "node:assert/strict";

import { resolvePipelineStartRequest } from "../extension/sidepanel/pipeline-run-request.js";

{
  const request = resolvePipelineStartRequest({
    startStage: "notes",
    transcriptText: " 主持人：hello\n嘉宾：world\n",
    maxChars: 1000,
    hasWorkingNotes: false,
    hasBookletDraft: false,
    userTitle: "",
    generatedTitle: "流行文化中的保守转向",
    latestDraftTitle: "",
    latestWorkingNotesTitle: "",
    language: " zh-CN ",
    episodeUrl: " https://example.com/ep/1 ",
  });
  assert.equal(request.transcriptText, "主持人：hello\n嘉宾：world");
  assert.equal(request.currentTitle, "流行文化中的保守转向");
  assert.equal(request.titleHint, "流行文化中的保守转向");
  assert.equal(request.sourceTitleHint, "流行文化中的保守转向");
  assert.equal(request.language, "zh-CN");
  assert.equal(request.episodeUrl, "https://example.com/ep/1");
}

{
  const request = resolvePipelineStartRequest({
    startStage: "draft",
    transcriptText: "主持人：hello",
    maxChars: 1000,
    hasWorkingNotes: true,
    hasBookletDraft: false,
    hasFreshDerivedState: true,
    userTitle: "",
    generatedTitle: "自动标题",
    latestDraftTitle: "上一轮 Draft 标题",
    latestWorkingNotesTitle: "上一轮 Notes 标题",
    language: "zh-CN",
    episodeUrl: "",
  });
  assert.equal(request.currentTitle, "上一轮 Draft 标题");
  assert.equal(request.titleHint, "上一轮 Draft 标题");
  assert.equal(request.sourceTitleHint, "自动标题");
  assert.equal(request.episodeUrl, undefined);
}

assert.throws(
  () =>
    resolvePipelineStartRequest({
      startStage: "notes",
      transcriptText: "   ",
      maxChars: 1000,
    }),
  /请先粘贴逐字稿，或上传 \.txt 逐字稿文档，再生成。/,
);

assert.throws(
  () =>
    resolvePipelineStartRequest({
      startStage: "notes",
      transcriptText: "123456",
      maxChars: 5,
    }),
  /逐字稿太长了。当前上限是 5 个字符。/,
);

assert.throws(
  () =>
    resolvePipelineStartRequest({
      startStage: "draft",
      transcriptText: "主持人：hello",
      maxChars: 1000,
      hasWorkingNotes: false,
    }),
  /当前没有可继续使用的内容要点。请先从头生成一次。/,
);

assert.throws(
  () =>
    resolvePipelineStartRequest({
      startStage: "epub",
      transcriptText: "主持人：hello",
      maxChars: 1000,
      hasWorkingNotes: true,
      hasBookletDraft: false,
    }),
  /当前没有可继续使用的电子书草稿。请先重新生成电子书草稿。/,
);

assert.throws(
  () =>
    resolvePipelineStartRequest({
      startStage: "draft",
      transcriptText: "主持人：hello",
      maxChars: 1000,
      hasWorkingNotes: true,
      hasBookletDraft: true,
      hasFreshDerivedState: false,
    }),
  /当前可继续使用的中间结果属于上一份逐字稿。请先从头生成一次。/,
);

console.log("pipeline run request guards: ok");
