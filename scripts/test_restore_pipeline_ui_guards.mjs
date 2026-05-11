#!/usr/bin/env node

import assert from "node:assert/strict";

import {
  derivePipelineStepUiState,
  deriveRestoredPipelineUi,
} from "../extension/sidepanel/restore-pipeline-ui.js";

{
  const step = derivePipelineStepUiState({
    stepKey: "notes",
    state: "completed",
    statusText: "完成",
    canView: false,
    hasProcessStages: true,
  });
  assert.equal(step.statusMode, "text");
  assert.equal(step.showViewButton, false);
  assert.equal(step.showProcessButton, false);
}

{
  const step = derivePipelineStepUiState({
    stepKey: "draft",
    state: "completed",
    statusText: "完成",
    canView: true,
    hasProcessStages: true,
  });
  assert.equal(step.showViewButton, true);
  assert.equal(step.showProcessButton, true);
}

{
  const step = derivePipelineStepUiState({
    stepKey: "epub",
    state: "active",
    statusText: "打包 EPUB 文件中...",
    hasProcessStages: true,
  });
  assert.equal(step.statusMode, "spinner");
  assert.equal(step.showViewButton, false);
  assert.equal(step.showProcessButton, false);
}

{
  const ui = deriveRestoredPipelineUi(
    {
      normalizedTranscript: null,
      workingNotes: null,
      bookletDraft: null,
      artifactSummary: { file_name: "run.epub" },
    },
    { sourceKind: "history" },
  );
  assert.equal(ui.showPipeline, true);
  assert.equal(ui.notes.statusText, "服务端已生成");
  assert.equal(ui.notes.canView, false);
  assert.equal(ui.notes.showViewButton, false);
  assert.equal(ui.notes.showProcessButton, false);
  assert.equal(ui.draft.statusText, "服务端已生成");
  assert.equal(ui.draft.canView, false);
  assert.equal(ui.draft.showViewButton, false);
  assert.equal(ui.epub.statusText, "历史记录，需重新生成下载");
  assert.equal(ui.artifactMessage, "历史记录里只保留了导出结果，下载需要重新生成");
  assert.deepEqual(ui.progress, {
    status: "已完成",
    stage: "完成",
    percentage: 100,
  });
}

{
  const ui = deriveRestoredPipelineUi({
    normalizedTranscript: { plainText: "主持人：你好" },
    workingNotes: { title: "测试", sections: [] },
    bookletDraft: null,
    artifactSummary: null,
  });
  assert.equal(ui.showPipeline, true);
  assert.equal(ui.notes.state, "completed");
  assert.equal(ui.notes.canView, true);
  assert.equal(ui.notes.showViewButton, true);
  assert.equal(ui.draft.state, "");
  assert.equal(ui.draft.showViewButton, false);
  assert.equal(ui.epub.state, "");
  assert.deepEqual(ui.progress, {
    status: "已恢复",
    stage: "内容要点已恢复，等待继续",
    percentage: 35,
  });
}

{
  const ui = deriveRestoredPipelineUi({
    normalizedTranscript: { plainText: "主持人：你好" },
    workingNotes: { title: "测试", sections: [] },
    bookletDraft: { title: "Draft", sections: [{ heading: "一" }] },
    artifactSummary: null,
  });
  assert.equal(ui.showPipeline, true);
  assert.equal(ui.notes.state, "completed");
  assert.equal(ui.draft.state, "completed");
  assert.equal(ui.draft.canView, true);
  assert.equal(ui.draft.showViewButton, true);
  assert.equal(ui.epub.statusText, "等待中");
  assert.deepEqual(ui.progress, {
    status: "已恢复",
    stage: "电子书草稿已恢复，等待继续",
    percentage: 75,
  });
}

console.log("restore pipeline ui guards: ok");
