#!/usr/bin/env node

import assert from "node:assert/strict";

import { normalizeTranscriptInput, previewSpeakerRegistry } from "../extension/sidepanel/local-pipeline.js";

{
  const transcript = [
    "发言人1   00:00",
    "You should bet on me bad bad bad. 大家好。",
    "发言人2   00:05",
    "欢迎来到节目。我是小夏。",
    "发言人3   00:08",
    "我是小刚。",
    "发言人4   00:10",
    "我是小林。",
    "发言人1   00:12",
    "你牛逼。",
    "发言人1   00:14",
    "在某一个话题上。",
    "发言人1   00:16",
    "You should bet on me gonna wanna get behind me.",
    "发言人1   00:18",
    "说明他的。",
    "发言人1   00:20",
    "我们都。",
    "发言人1   00:22",
    "I mean, you should bet on me before my team was on nike.",
    "发言人2   00:20",
    "我们今天聊一个新平台。",
  ].join("\n");
  const normalized = normalizeTranscriptInput(transcript, "测试节目");
  const registry = normalized.speakerRegistry.map((entry) => entry.canonical_name);
  assert.ok(!registry.includes("发言人1"), "low-signal residual generic speaker should be suppressed from the final speaker registry");
  assert.ok(normalized.segments.every((segment) => segment.speaker_slot !== "发言人1"), "suppressed residual generic speaker segments should not survive in normalized output");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是小林。",
    "发言人3   00:03",
    "我是小夏。",
    "发言人1   00:06",
    "我们最近试了一套新方法。要不明明来介绍一下。",
    "发言人2   00:10",
    "这个模型其实和 Atomic Habits 很像，我这周正好又拿出来看了一遍。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试节目");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("明明"), "prompted intro should assign 明明 to the next unresolved speaker");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是小林。",
    "发言人3   00:03",
    "我是小夏。",
    "发言人1   00:06",
    "明明要不你展开说一下，为什么这个模型跟掌握习惯这么像？",
    "发言人2   00:10",
    "它核心上还是提示、动机、能力和及时反馈。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试节目");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("明明"), "direct handoff phrasing should also resolve 明明");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是小林。",
    "发言人3   00:03",
    "我是小夏。",
    "发言人1   00:06",
    "要不明明来介绍一下这套方法。",
    "发言人2   00:10",
    "好的。我最近想改一个习惯，就是不要早上在床上刷手机，不然我起床后第一件事总是去上厕所。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试节目");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("明明"), "explicit handoff should not be overridden by nearby topical nouns like 厕所");
  assert.ok(!canonicalNames.includes("厕所"), "topical nouns should not replace the handed-off speaker name");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是主持甲。",
    "发言人2   00:04",
    "我是嘉宾乙。",
    "发言人1   00:07",
    "昨天我们还在讨论这次公开资料整理的边界。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "Vol.258｜嘉宾：嘉宾乙");
  assert.deepEqual(
    registry.map((entry) => entry.canonical_name),
    ["主持甲", "嘉宾乙"],
    "existing self-intro + title-backed mapping should stay stable",
  );
}

{
  const transcript = [
    "发言人3   00:19",
    "大家好，欢迎来到测试圆桌。我是小夏。",
    "发言人1   00:22",
    "我是小刚我是。",
    "发言人3   00:53",
    "先各位主播先要不先自我说一下最近这个自己看哪一些，我们都看过的，有话说的。Ok要不明明进来，你看了哪一些，然后快速说一下。",
    "发言人2   01:31",
    "我最近重新看了案例一。我前两天刚刚看了案例二，我是先看了文档，再看了演示。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试圆桌｜No.41");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("小夏"), "clean self intro should still resolve stable names");
  assert.ok(canonicalNames.includes("明明"), "handoff phrasing with 进来 should resolve the addressed speaker");
  assert.ok(!canonicalNames.includes("小刚我是"), "broken self-intro fragments should not be promoted to speaker names");
  assert.ok(!canonicalNames.includes("先看了文档"), "content phrases should not be promoted to speaker names");
}

{
  const transcript = [
    "发言人3   00:19",
    "大家好，欢迎来到测试圆桌。我是小夏。",
    "发言人1   00:22",
    "我是小刚我是。",
    "发言人3   00:25",
    "小林耶，我们又进入了新的一期。",
    "发言人2   00:31",
    "我是明明。",
    "发言人3   00:40",
    "还是小林大举手。小林先说。",
    "发言人1   00:45",
    "我先提问一下，上一季是十五个小时吗？",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试圆桌｜No.41");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("小林"), "opening roster language like 小林压轴 / 小林先说 should resolve the remaining anonymous slot");
}

{
  const transcript = [
    "发言人1   00:21",
    "大家好，欢迎来到测试圆桌，我是小夏。",
    "发言人2   00:24",
    "我是明。",
    "发言人3   00:25",
    "我是小林。",
    "发言人1   01:05",
    "然后明明也说，他说这个确实也是有，所以我们就要来聊一下。",
    "发言人2   01:12",
    "我觉得这种焦虑确实挺普遍的。",
    "发言人1   07:53",
    "明明怎么样？最近在干啥？",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试圆桌｜No.37：如何整理项目材料");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("明明"), "single-character self intro should expand to transcript-backed doubled nickname when 明明 is the stronger repeated form");
  assert.ok(!canonicalNames.includes("明"), "single-character placeholder should not remain canonical when transcript strongly prefers 明明");
}

{
  const transcript = [
    "发言人1   00:21",
    "大家好，欢迎来到测试圆桌，我是小夏。",
    "发言人2   00:24",
    "我是明。",
    "发言人3   00:25",
    "我是小林。",
    "发言人1   01:05",
    "夏夏你先讲讲，然后明明也说说这个问题。",
    "发言人1   07:53",
    "夏夏最近是不是又买了新麦克风？",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试圆桌｜No.37：如何整理项目材料");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("小夏"), "stable self-intro names should not be overridden by a more frequent nickname alias");
  assert.ok(!canonicalNames.includes("夏夏"), "nickname mentions should stay aliases when the self intro already established 小夏");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是小夏。",
    "发言人2   00:05",
    "我是差不多是2022年开始做投资的，今天来聊聊最近的市场。",
    "发言人1   00:10",
    "我们今天就从一个最基本的问题开始。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, {
    titleHint: "投资圆桌",
    shownotesText: "🎤 本期嘉宾\n顾问甲@研究室，项目研究员，圆桌半个主播",
  });
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(canonicalNames.includes("顾问甲@研究室"), "shownotes-first guest lines should recover the anonymous slot with the first source-backed display chunk");
  assert.ok(!canonicalNames.includes("差不多是"), "transcript fragments should not outrank source-backed speaker names");
}

{
  const transcript = [
    "发言人1   00:00",
    "大家好，欢迎来到节目。我是差不多是2022年开始做研究的。",
    "发言人2   00:05",
    "我是明明。",
  ].join("\n");
  const registry = previewSpeakerRegistry(transcript, "测试节目");
  const canonicalNames = registry.map((entry) => entry.canonical_name);
  assert.ok(!canonicalNames.includes("差不多是"), "self intro extraction should require a clean right boundary before promoting a speaker name");
  assert.ok(canonicalNames.includes("明明"), "cleanly bounded self intros should still be preserved");
}

{
  const transcript = [
    "发言人1   00:00",
    "【片头曲】",
    "发言人1   00:01",
    "Just stop your crying",
    "发言人2   00:05",
    "大家好，欢迎来到节目。我是小夏。",
  ].join("\n");
  const normalized = normalizeTranscriptInput(transcript, "测试节目");
  assert.ok(
    !normalized.segments.some((segment) => /stop your crying/i.test(segment.text)),
    "explicit music cues (and their immediate lyric continuations) should not survive normalization",
  );
}

console.log("speaker registry guards: ok");
