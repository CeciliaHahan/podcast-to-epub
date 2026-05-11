#!/usr/bin/env node

import assert from "node:assert/strict";

import {
  chooseArtifactTitle,
  chooseValidatedExportTitle,
  isBadArtifactTitle,
  isGenericSpeakerLabelValue,
  normalizeSpeakerLabel,
} from "../extension/sidepanel/shared-text.js";

{
  assert.equal(isBadArtifactTitle("2026-03-25"), true);
  assert.equal(isBadArtifactTitle("speaker 2"), true);
  assert.equal(isBadArtifactTitle("大家好"), true);
  assert.equal(isBadArtifactTitle("如何把口头访谈整理成可读材料"), false);
}

{
  const title = chooseArtifactTitle("speaker 3", "2026-03-25", {
    sections: [{ heading: "从录音文本到阅读材料：一种工作流" }],
    summary: [],
  });
  assert.equal(title, "从录音文本到阅读材料：一种工作流");
}

{
  const title = chooseValidatedExportTitle({
    userTitle: "",
    sourceTitle: "speaker 1",
    workingNotesTitle: "大家好，欢迎收听",
    draftTitle: "从信息输入到可执行输出",
    sections: [],
    summary: [],
  });
  assert.equal(title, "从信息输入到可执行输出");
}

{
  const title = chooseValidatedExportTitle({
    userTitle: "",
    sourceTitle: "12. 圆桌讨论：旧项目如何整理成新的学习材料？",
    workingNotesTitle: "整理旧项目背后的输入边界与输出判断",
    draftTitle: "整理旧项目背后的输入边界与输出判断",
    sections: [],
    summary: [],
  });
  assert.equal(title, "12. 圆桌讨论：旧项目如何整理成新的学习材料？");
}

{
  assert.equal(normalizeSpeakerLabel(" 主持人 A "), "主持人a");
  assert.equal(isGenericSpeakerLabelValue("speaker 12"), true);
  assert.equal(isGenericSpeakerLabelValue("发言人 3"), true);
  assert.equal(isGenericSpeakerLabelValue("小夏"), false);
}

console.log("shared text guards: ok");
