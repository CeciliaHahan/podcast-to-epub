import assert from "node:assert/strict";

import { finalizeBookletDraftForExport } from "../extension/sidepanel/local-epub.js";

{
  const finalized = finalizeBookletDraftForExport({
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
          quotes: [
            {
              text: "讲者说，反复让对方重做同一个动作之前，应该先检查是不是任务描述本身没有写清楚。",
            },
          ],
          dialogue: [],
          dialogue_windows: [],
        },
      ],
    },
    workingNotes: {
      title: "081｜巅峰对决",
      summary: [],
      sections: [
        {
          heading: "测试",
          sparks: [
            {
              speaker: "发言人3",
              text: "讲者说，反复让对方重做同一个动作之前，应该先检查是不是任务描述本身没有写清楚。",
            },
          ],
          quotes: [],
          dialogue_windows: [],
        },
      ],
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
        { speaker_slot: "发言人3", speaker: "发言人3", text: "两个人是职业运动员。" },
        { speaker_slot: "发言人4", speaker: "一方", text: "我是一方。对。" },
      ],
      plainText: "小杨：简短插话。讲者丁：我是讲者丁。关键节点。发言人3：两个人是职业运动员。一方：我是一方。对。",
    },
    sourceImport: {
      sourceTitle: "081｜巅峰对决",
      shownotesText: "",
    },
    titleCandidates: {
      sourceTitle: "081｜巅峰对决",
    },
  });

  assert.deepEqual(finalized.bookletDraft.sections[0].quotes, [
    {
      speaker: "小杨",
      text: "讲者说，反复让对方重做同一个动作之前，应该先检查是不是任务描述本身没有写清楚。",
    },
  ]);
}

{
  const finalized = finalizeBookletDraftForExport({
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
          quotes: [
            {
              text: "剧中母亲对儿子说“我很抱歉让你觉得你不能告诉我”，这种承担责任的态度而非仅仅是“接纳”，让观众感到治愈。",
            },
          ],
          dialogue: [],
          dialogue_windows: [],
        },
      ],
    },
    workingNotes: {
      title: "081｜巅峰对决",
      summary: [],
      sections: [
        {
          heading: "测试",
          sparks: [],
          quotes: [],
          dialogue_windows: [
            {
              window_id: "dw_13",
              speaker_slots: ["发言人2", "发言人3"],
              turns: [
                {
                  speaker: "讲者丁",
                  text: "然后小夏就很直接地说，我接受这个版本，但需要把来源边界写清楚。作为做项目的人，这句话很关键。",
                },
                {
                  speaker: "发言人3",
                  text: "这个体系就对了。",
                },
              ],
            },
          ],
        },
      ],
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人2", canonical_name: "讲者丁", aliases: [], evidence: { turn_count: 48, speaker_label_hits: 50 } },
        { speaker_slot: "发言人3", canonical_name: "发言人3", aliases: [], evidence: { turn_count: 66, speaker_label_hits: 0 } },
      ],
      dialogueWindows: [{ speaker_slots: ["发言人2", "发言人3"] }],
      segments: [
        { speaker_slot: "发言人2", speaker: "讲者丁", text: "我是讲者丁。关键节点。" },
        { speaker_slot: "发言人3", speaker: "发言人3", text: "这个体系就对了。" },
      ],
      plainText: "讲者丁：我是讲者丁。关键节点。发言人3：这个体系就对了。",
    },
    sourceImport: {
      sourceTitle: "081｜巅峰对决",
      shownotesText: "",
    },
    titleCandidates: {
      sourceTitle: "081｜巅峰对决",
    },
  });

  assert.deepEqual(finalized.bookletDraft.sections[0].quotes, []);
}

{
  const finalized = finalizeBookletDraftForExport({
    bookletDraft: {
      title: "人生设计课",
      sections: [
        {
          id: "section_1",
          heading: "重力问题",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [
            {
              speaker: "Melody",
              text: "嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。",
            },
            {
              speaker: "Melody",
              text: "不能解决的问题不是问题，而是需要接受的现实。",
            },
          ],
          dialogue: [],
          dialogue_windows: [],
        },
        {
          id: "section_2",
          heading: "多元路径",
          intro: "测试",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [
            {
              speaker: "Melody",
              text: "嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。",
            },
            {
              speaker: "Melody",
              text: "人生不是只有一条最优路径，很多路径都能通向丰盛的体验。",
            },
          ],
          dialogue: [],
          dialogue_windows: [],
        },
      ],
    },
    workingNotes: {
      title: "人生设计课",
      summary: [],
      sections: [
        {
          heading: "重力问题",
          sparks: [
            {
              speaker: "Melody",
              text: "嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。",
            },
            {
              speaker: "Melody",
              text: "不能解决的问题不是问题，而是需要接受的现实。",
            },
          ],
          quotes: [],
          dialogue_windows: [],
        },
        {
          heading: "多元路径",
          sparks: [
            {
              speaker: "Melody",
              text: "嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。",
            },
            {
              speaker: "Melody",
              text: "人生不是只有一条最优路径，很多路径都能通向丰盛的体验。",
            },
          ],
          quotes: [],
          dialogue_windows: [],
        },
      ],
    },
    normalizedTranscript: {
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "Melody", aliases: [], evidence: { turn_count: 80, speaker_label_hits: 80 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "Melody", text: "嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。" },
        { speaker_slot: "发言人1", speaker: "Melody", text: "不能解决的问题不是问题，而是需要接受的现实。" },
        { speaker_slot: "发言人1", speaker: "Melody", text: "人生不是只有一条最优路径，很多路径都能通向丰盛的体验。" },
      ],
      plainText: "Melody：嗨大家好，欢迎来到纵横四海，我是Melody，今天我们来读人生设计课。Melody：不能解决的问题不是问题，而是需要接受的现实。Melody：人生不是只有一条最优路径，很多路径都能通向丰盛的体验。",
    },
    sourceImport: {
      sourceTitle: "人生设计课",
      shownotesText: "",
    },
    titleCandidates: {
      sourceTitle: "人生设计课",
    },
  });

  assert.deepEqual(
    finalized.bookletDraft.sections.map((section) => (section.quotes || []).map((entry) => entry.text)),
    [
      ["不能解决的问题不是问题，而是需要接受的现实。"],
      ["人生不是只有一条最优路径，很多路径都能通向丰盛的体验。"],
    ],
  );
}

console.log("quote speaker recovery: ok");
