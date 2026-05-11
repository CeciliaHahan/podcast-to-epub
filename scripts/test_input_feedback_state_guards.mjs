import assert from "node:assert/strict";

import {
  buildTranscriptIdleMessage,
  buildSourceImportFeedbackState,
  buildTranscriptFeedbackState,
} from "../extension/sidepanel/input-feedback-state.js";

{
  const loading = buildSourceImportFeedbackState({ phase: "loading" });
  assert.deepEqual(loading, {
    message: "正在导入来源信息…",
    tone: "muted",
  });
}

{
  const loading = buildSourceImportFeedbackState({ phase: "loading", interfaceLanguage: "en" });
  assert.deepEqual(loading, {
    message: "Importing source info...",
    tone: "muted",
  });
}

{
  const success = buildSourceImportFeedbackState({
    phase: "success",
    sourceImport: {
      sourceTitle: "节目标题",
      shownotesText: "shownotes",
      audioUrl: "https://audio.example.com/test.mp3",
    },
  });
  assert.deepEqual(success, {
    message: "已导入来源信息：标题、shownotes 和音频链接都已补充。",
    tone: "success",
  });
}

{
  const failure = buildSourceImportFeedbackState({
    phase: "error",
    errorMessage: "只支持导入小宇宙单集链接",
  });
  assert.deepEqual(failure, {
    message: "只支持导入小宇宙单集链接",
    tone: "error",
  });
}

{
  const stale = buildSourceImportFeedbackState({ phase: "stale" });
  assert.deepEqual(stale, {
    message: "链接已更新，请重新导入来源信息。",
    tone: "muted",
  });
}

{
  assert.equal(
    buildTranscriptIdleMessage("transcript_missing"),
    "拿到逐字稿后，可直接粘贴，也可上传 .txt 文档。",
  );
}

{
  assert.equal(
    buildTranscriptIdleMessage("transcript_ready"),
    "",
  );
}

{
  const loading = buildTranscriptFeedbackState({ phase: "loading" });
  assert.deepEqual(loading, {
    message: "正在读取逐字稿文档…",
    tone: "muted",
  });
}

{
  const idle = buildTranscriptFeedbackState({
    phase: "idle",
    entryMode: "transcript_missing",
  });
  assert.deepEqual(idle, {
    message: "拿到逐字稿后，可直接粘贴，也可上传 .txt 文档。",
    tone: "muted",
  });
}

{
  const success = buildTranscriptFeedbackState({
    phase: "success",
    fileName: "sample.txt",
  });
  assert.deepEqual(success, {
    message: "已导入逐字稿文档：sample.txt。现在可以继续生成 EPUB 电子书。",
    tone: "success",
  });
}

{
  const success = buildTranscriptFeedbackState({
    phase: "success",
    fileName: "sample.txt",
    interfaceLanguage: "en",
  });
  assert.deepEqual(success, {
    message: "Transcript file imported: sample.txt. You can continue to EPUB now.",
    tone: "success",
  });
}

{
  const failure = buildTranscriptFeedbackState({
    phase: "error",
    errorMessage: "暂时只支持 .txt 文件",
  });
  assert.deepEqual(failure, {
    message: "暂时只支持 .txt 文件",
    tone: "error",
  });
}

console.log("input feedback state guards: ok");
