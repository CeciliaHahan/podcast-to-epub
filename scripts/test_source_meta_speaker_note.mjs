import assert from "node:assert/strict";

import { previewIntroBodyHtmlForExport } from "../extension/sidepanel/local-epub.js";

{
  const intro = previewIntroBodyHtmlForExport({
    draft: {
      title: "测试标题",
      sections: [
        {
          id: "section_1",
          heading: "第一节",
          intro: "intro",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "主持甲", text: "一句话。" }],
          dialogue: [{ text: "阿娇：另一句话。", source_window_id: "dw_01" }],
          dialogue_windows: [],
        },
      ],
    },
    language: "zh-CN",
    workingNotes: {
      title: "测试标题",
      summary: [],
      sections: [],
    },
    sourceMeta: {
      sourceTitle: "来源标题",
      canonicalEpisodeUrl: "https://example.com",
      participantNames: ["主持甲"],
    },
  });

  assert.match(intro, /逐字稿中的发言人识别可能存在偏差/);
}

{
  const intro = previewIntroBodyHtmlForExport({
    draft: {
      title: "测试标题",
      sections: [
        {
          id: "section_1",
          heading: "第一节",
          intro: "intro",
          claims: [],
          why: [],
          butAlso: [],
          evidence: [],
          quotes: [{ speaker: "发言人1", text: "一句话。" }],
          dialogue: [{ text: "发言人2：另一句话。", source_window_id: "dw_01" }],
          dialogue_windows: [],
        },
      ],
    },
    language: "zh-CN",
    workingNotes: {
      title: "测试标题",
      summary: [],
      sections: [],
    },
    sourceMeta: {
      sourceTitle: "来源标题",
      canonicalEpisodeUrl: "https://example.com",
      participantNames: ["主持甲"],
    },
  });

  assert.match(intro, /逐字稿中的发言人识别可能存在偏差/);
}

console.log("source meta speaker note: ok");
