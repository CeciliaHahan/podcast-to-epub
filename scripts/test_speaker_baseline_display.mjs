import assert from "node:assert/strict";

import {
  finalizeBookletDraftForExport,
  previewSpeakerDisplayDraftForExport,
} from "../extension/sidepanel/local-epub.js";

function extractDisplayedSpeakers(bookletDraft) {
  const speakers = new Set();
  for (const section of bookletDraft.sections || []) {
    for (const quote of section.quotes || []) {
      if (quote?.speaker) {
        speakers.add(quote.speaker);
      }
    }
    for (const dialogue of section.dialogue || []) {
      const text = typeof dialogue === "string" ? dialogue : dialogue?.text || "";
      for (const match of text.matchAll(/([^：\s]{1,12})：/gu)) {
        speakers.add(match[1]);
      }
    }
  }
  return [...speakers].sort((left, right) => left.localeCompare(right, "zh-Hans-CN"));
}

{
  const title = "E01 主持甲对话蓝添：把项目材料整理成可复用资产";
  const pollutedTitle = "E01 主持佳对话蓝天：把项目材料整理成可复用资产";
  const finalized = finalizeBookletDraftForExport({
    titleCandidates: {
      userTitle: "",
      sourceTitle: title,
    },
    sourceImport: {
      sourceTitle: title,
      shownotesText: "欢迎来到《公开样例》，我是主持甲。今天请到了我的好朋友蓝添来做客。",
    },
    workingNotes: {
      title: pollutedTitle,
      summary: [],
      sections: [],
    },
    bookletDraft: {
      title: pollutedTitle,
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [
            { speaker: "主持佳", text: "欢迎大家来到第一期。" },
            { speaker: "蓝天", text: "我觉得边做边整理很重要。" },
          ],
          dialogue: [
            {
              text: "主持佳：欢迎你来。 蓝天：谢谢邀请。",
              source_window_id: "dw_01",
            },
          ],
          dialogue_windows: [],
        },
      ],
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "主持佳", aliases: [], evidence: { turn_count: 110, speaker_label_hits: 112 } },
        { speaker_slot: "发言人2", canonical_name: "蓝天", aliases: ["聊天"], evidence: { turn_count: 163, speaker_label_hits: 165 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "主持佳", text: "欢迎你来。" },
        { speaker_slot: "发言人2", speaker: "蓝天", text: "谢谢邀请。" },
      ],
      plainText: "主持佳：欢迎你来。蓝天：谢谢邀请。",
    },
    language: "zh-CN",
  });

  assert.equal(finalized.validation.speaker_alias_map["主持佳"], "主持甲");
  assert.equal(finalized.validation.speaker_alias_map["蓝天"], "蓝添");
  assert.deepEqual(finalized.validation.canonical_speakers, ["主持甲", "蓝添"]);
  assert.equal(finalized.validation.title_after, title);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "老友闲谈",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "讲者甲", text: "欢迎收听。" }],
          dialogue: [{ text: "讲者甲：欢迎。 讲者乙：好。 发言人2：嗯。", source_window_id: "dw_01" }],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "老友闲谈",
    },
    sourceImport: {
      sourceTitle: "老友闲谈",
      shownotesText: "主播：讲者甲 讲者乙\n嘉宾：讲者丙",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "讲者甲", aliases: [], evidence: { turn_count: 239, speaker_label_hits: 241 } },
        { speaker_slot: "发言人2", canonical_name: "发言人2", aliases: [], evidence: { turn_count: 98, speaker_label_hits: 0 } },
        { speaker_slot: "发言人3", canonical_name: "讲者乙", aliases: [], evidence: { turn_count: 123, speaker_label_hits: 125 } },
        { speaker_slot: "发言人4", canonical_name: "发言人4", aliases: [], evidence: { turn_count: 101, speaker_label_hits: 0 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "讲者甲", text: "欢迎收听。" },
        { speaker_slot: "发言人3", speaker: "讲者乙", text: "好。" },
        { speaker_slot: "发言人2", speaker: "发言人2", text: "嗯。" },
      ],
      plainText: "讲者甲：欢迎收听。讲者乙：好。发言人2：嗯。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "讲者甲");
  assert.deepEqual(extractDisplayedSpeakers(preview), ["发言人2", "讲者甲", "讲者乙"]);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "见面聊聊",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "拉黑功能", text: "不该保留。" }],
          dialogue: [{ text: "我我：不该保留。 发言人2：可以保留槽位。", source_window_id: "dw_01" }],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "见面聊聊",
    },
    sourceImport: {
      sourceTitle: "见面聊聊",
      shownotesText: "",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "拉黑功能", aliases: [], evidence: { turn_count: 377, speaker_label_hits: 379 } },
        { speaker_slot: "发言人2", canonical_name: "发言人2", aliases: [], evidence: { turn_count: 128, speaker_label_hits: 0 } },
        { speaker_slot: "发言人4", canonical_name: "我我", aliases: ["说我"], evidence: { turn_count: 310, speaker_label_hits: 312 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "拉黑功能", text: "不该保留。" },
        { speaker_slot: "发言人4", speaker: "我我", text: "不该保留。" },
        { speaker_slot: "发言人2", speaker: "发言人2", text: "可以保留槽位。" },
      ],
      plainText: "拉黑功能：不该保留。我我：不该保留。发言人2：可以保留槽位。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "发言人1");
  assert.deepEqual(extractDisplayedSpeakers(preview), ["发言人1", "发言人2", "发言人4"]);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "081｜巅峰对决",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "小杨", text: "这段安全空间很重要。" }],
          dialogue: [{ text: "讲者丁：关键节点。 发言人3：两个人都在协作。 一方：对。", source_window_id: "dw_01" }],
          dialogue_windows: [
            {
              window_id: "dw_01",
              speaker_slots: ["发言人2", "发言人3", "发言人4"],
              turns: [
                { speaker: "讲者丁", text: "关键节点。" },
                { speaker: "发言人3", text: "两个人都在协作。" },
                { speaker: "一方", text: "对。" },
              ],
            },
          ],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "081｜巅峰对决",
    },
    sourceImport: {
      sourceTitle: "081｜巅峰对决",
      shownotesText: "",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "小杨", aliases: [], evidence: { turn_count: 2, speaker_label_hits: 4 } },
        { speaker_slot: "发言人2", canonical_name: "讲者丁", aliases: [], evidence: { turn_count: 48, speaker_label_hits: 50 } },
        { speaker_slot: "发言人3", canonical_name: "发言人3", aliases: [], evidence: { turn_count: 66, speaker_label_hits: 0 } },
        { speaker_slot: "发言人4", canonical_name: "一方", aliases: [], evidence: { turn_count: 42, speaker_label_hits: 44 } },
      ],
      dialogueWindows: [
        { speaker_slots: ["发言人2", "发言人3"] },
        { speaker_slots: ["发言人4", "发言人3"] },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "小杨", text: "简短插话。" },
        { speaker_slot: "发言人2", speaker: "讲者丁", text: "我是讲者丁。关键节点。" },
        { speaker_slot: "发言人3", speaker: "发言人3", text: "两个人都在协作。" },
        { speaker_slot: "发言人4", speaker: "一方", text: "我是一方。对。" },
      ],
      plainText: "小杨：简短插话。讲者丁：我是讲者丁。关键节点。发言人3：两个人都在协作。一方：我是一方。对。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "小杨");
  assert.deepEqual(extractDisplayedSpeakers(preview), ["讲者丁", "小杨", "一方"]);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "10. 为什么我要和学习伙伴一起读书",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "发言人1", text: "单人播客原话。" }],
          dialogue: [],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "10. 为什么我要和学习伙伴一起读书",
    },
    sourceImport: {
      sourceTitle: "10. 为什么我要和学习伙伴一起读书",
      shownotesText: "本期主播：\n讲者甲",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 94, speaker_label_hits: 0 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: "单人播客原话。" },
      ],
      plainText: "发言人1：单人播客原话。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "讲者甲");
  assert.deepEqual(extractDisplayedSpeakers(preview), ["讲者甲"]);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "14. 冬日工作流检查 感谢记录，感谢复盘，感谢协作",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [
            { speaker: "发言人1", text: "这套工作流里那种连续记录的感觉很难被临时整理替代。" },
            { speaker: "讲者乙", text: "复盘让这些分散的感受终于能彼此连起来。" },
          ],
          dialogue: [
            {
              text: "发言人1：这套工作流里那种连续记录的感觉很难被临时整理替代。 讲者乙：复盘让这些分散的感受终于能彼此连起来。",
              source_window_id: "dw_01",
            },
          ],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "14. 冬日工作流检查 感谢记录，感谢复盘，感谢协作",
    },
    sourceImport: {
      sourceTitle: "14. 冬日工作流检查 感谢记录，感谢复盘，感谢协作",
      shownotesText: "本期人物：讲者甲, 讲者乙",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 94, speaker_label_hits: 0 } },
        { speaker_slot: "发言人2", canonical_name: "讲者乙", aliases: [], evidence: { turn_count: 88, speaker_label_hits: 6 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: "这套工作流里那种连续记录的感觉很难被临时整理替代。" },
        { speaker_slot: "发言人2", speaker: "讲者乙", text: "复盘让这些分散的感受终于能彼此连起来。" },
      ],
      plainText: "发言人1：这套工作流里那种连续记录的感觉很难被临时整理替代。讲者乙：复盘让这些分散的感受终于能彼此连起来。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "讲者甲");
  assert.deepEqual(extractDisplayedSpeakers(preview), ["讲者甲", "讲者乙"]);
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "三人冬夜漫谈",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [
            { speaker: "发言人1", text: "我觉得冬天最珍贵的是那种一起发呆的时间。" },
            { speaker: "讲者乙", text: "而且互联网确实让很多原本孤立的感受有了回声。" },
            { speaker: "讲者丙", text: "创作最妙的部分就是它会把季节感重新保存下来。" },
          ],
          dialogue: [
            {
              text: "发言人1：我觉得冬天最珍贵的是那种一起发呆的时间。 讲者乙：而且互联网确实让很多原本孤立的感受有了回声。 讲者丙：创作最妙的部分就是它会把季节感重新保存下来。",
              source_window_id: "dw_02",
            },
          ],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "三人冬夜漫谈",
    },
    sourceImport: {
      sourceTitle: "三人冬夜漫谈",
      shownotesText: "本期人物：讲者甲, 讲者乙, 讲者丙",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 66, speaker_label_hits: 0 } },
        { speaker_slot: "发言人2", canonical_name: "讲者乙", aliases: [], evidence: { turn_count: 61, speaker_label_hits: 5 } },
        { speaker_slot: "发言人3", canonical_name: "讲者丙", aliases: [], evidence: { turn_count: 58, speaker_label_hits: 4 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: "我觉得冬天最珍贵的是那种一起发呆的时间。" },
        { speaker_slot: "发言人2", speaker: "讲者乙", text: "而且互联网确实让很多原本孤立的感受有了回声。" },
        { speaker_slot: "发言人3", speaker: "讲者丙", text: "创作最妙的部分就是它会把季节感重新保存下来。" },
      ],
      plainText: "发言人1：我觉得冬天最珍贵的是那种一起发呆的时间。讲者乙：而且互联网确实让很多原本孤立的感受有了回声。讲者丙：创作最妙的部分就是它会把季节感重新保存下来。",
    },
  });

  const displayed = extractDisplayedSpeakers(preview);
  assert.equal(preview.sections[0].quotes[0].speaker, "讲者甲");
  assert.ok(displayed.includes("讲者甲"));
  assert.ok(displayed.includes("讲者乙"));
  assert.ok(displayed.includes("讲者丙"));
}

{
  const preview = previewSpeakerDisplayDraftForExport({
    bookletDraft: {
      title: "四人误差边界测试",
      sections: [
        {
          id: "section_1",
          heading: "测试",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "发言人1", text: "人数没对齐时不该自动乱补。" }],
          dialogue: [{ text: "发言人1：人数没对齐时不该自动乱补。", source_window_id: "dw_03" }],
          dialogue_windows: [],
        },
      ],
    },
    titleCandidates: {
      userTitle: "",
      sourceTitle: "四人误差边界测试",
    },
    sourceImport: {
      sourceTitle: "四人误差边界测试",
      shownotesText: "本期人物：讲者甲, 讲者乙, 讲者丙",
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 66, speaker_label_hits: 0 } },
        { speaker_slot: "发言人2", canonical_name: "讲者乙", aliases: [], evidence: { turn_count: 61, speaker_label_hits: 5 } },
        { speaker_slot: "发言人3", canonical_name: "讲者丙", aliases: [], evidence: { turn_count: 58, speaker_label_hits: 4 } },
        { speaker_slot: "发言人4", canonical_name: "旁白", aliases: [], evidence: { turn_count: 12, speaker_label_hits: 2 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: "人数没对齐时不该自动乱补。" },
        { speaker_slot: "发言人2", speaker: "讲者乙", text: "第二句。" },
        { speaker_slot: "发言人3", speaker: "讲者丙", text: "第三句。" },
        { speaker_slot: "发言人4", speaker: "旁白", text: "第四句。" },
      ],
      plainText: "发言人1：人数没对齐时不该自动乱补。讲者乙：第二句。讲者丙：第三句。旁白：第四句。",
    },
  });

  assert.equal(preview.sections[0].quotes[0].speaker, "发言人1");
}

console.log("speaker baseline display: ok");
