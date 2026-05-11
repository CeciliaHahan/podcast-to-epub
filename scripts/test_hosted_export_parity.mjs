import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { createHostedBetaEpubFromTranscript } from "../backend/src/services/hostedBetaPipeline.js";

function readUint16(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

async function readStoredZipEntries(filePath) {
  const bytes = new Uint8Array(await fs.readFile(filePath));
  const entries = new Map();
  let offset = 0;

  while (offset + 4 <= bytes.length) {
    const signature = readUint32(bytes, offset);
    if (signature === 0x02014b50 || signature === 0x06054b50) {
      break;
    }
    assert.equal(signature, 0x04034b50, `unexpected zip local header at offset ${offset}`);
    const compressedSize = readUint32(bytes, offset + 18);
    const fileNameLength = readUint16(bytes, offset + 26);
    const extraLength = readUint16(bytes, offset + 28);
    const nameStart = offset + 30;
    const dataStart = nameStart + fileNameLength + extraLength;
    const name = new TextDecoder().decode(bytes.slice(nameStart, nameStart + fileNameLength));
    const data = bytes.slice(dataStart, dataStart + compressedSize);
    entries.set(name, new TextDecoder().decode(data));
    offset = dataStart + compressedSize;
  }

  return entries;
}

async function runHostedExportCase({
  title,
  sourceTitle,
  transcriptText,
  sourceContext,
  normalizedTranscript,
  workingNotes,
  bookletDraft,
} = {}) {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-hosted-export-parity-"));

  try {
    const result = await createHostedBetaEpubFromTranscript({
      title,
      sourceTitle,
      language: "zh-CN",
      transcriptText,
      metadata: {
        episode_url: sourceContext?.canonicalEpisodeUrl || sourceContext?.canonical_episode_url || "https://example.com/episodes/test",
      },
      sourceContext,
    }, {
      artifactsRoot,
      publicBaseUrl: "https://example.com",
      settings: {
        llmModel: "test-hosted-model",
        reasoningEffort: "medium",
      },
      async createWorkingNotesFromTranscript() {
        return {
          working_notes: workingNotes,
          normalized_transcript: normalizedTranscript,
          stages: [],
        };
      },
      async createBookletDraftFromWorkingNotes() {
        return {
          booklet_draft: bookletDraft,
          stages: [],
        };
      },
    });

    const artifact = result.artifacts?.[0];
    assert.ok(artifact?.file_name, "expected one persisted EPUB artifact");
    const artifactPath = path.join(artifactsRoot, result.job_id, artifact.file_name);
    return readStoredZipEntries(artifactPath);
  } finally {
    await fs.rm(artifactsRoot, { recursive: true, force: true });
  }
}

function buildSingleSpeakerSample({
  title = "10. 为什么我要和学习伙伴一起读书",
  shownotesText = "",
} = {}) {
  const quoteText = "我想和学习伙伴一起读书，不是因为追热点，而是因为我想把阅读重新变成一件有节奏感的事。";
  return {
    title,
    sourceTitle: title,
    transcriptText: `发言人1：${quoteText}`,
    normalizedTranscript: {
      mode: "speaker_turns",
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 94, speaker_label_hits: 0 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: quoteText },
      ],
      plainText: `发言人1：${quoteText}`,
      dialogueWindows: [],
      stats: {
        named_speaker_count: 1,
      },
    },
    workingNotes: {
      title,
      summary: ["这一期主要在讲读书俱乐部和阅读习惯。"],
      sections: [
        {
          heading: "第一节",
          gist: "这一节在讲读书俱乐部",
          claims: ["她解释了为什么想和学习伙伴一起读书。"],
          evidence: [{ speaker: "发言人1", text: quoteText }],
          dialogue_windows: [],
          sparks: [{ speaker: "发言人1", text: quoteText }],
        },
      ],
    },
    bookletDraft: {
      title,
      sections: [
        {
          id: "section_1",
          heading: "第一节",
          intro: "这一节在讲读书俱乐部",
          claims: ["她解释了为什么想和学习伙伴一起读书。"],
          why: ["因为这期是单人播客，人物显示应该尽量回到来源信息。"],
          butAlso: [],
          quotes: [{ speaker: "发言人1", text: quoteText }],
          dialogue_window_ids: [],
        },
      ],
    },
    sourceContext: {
      sourceType: "xiaoyuzhou_episode",
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/dualipa",
      trustedTitle: title,
      shownotesText,
    },
  };
}

{
  const sample = buildSingleSpeakerSample({
    shownotesText: "本期主播：\n讲者甲",
  });
  const entries = await runHostedExportCase(sample);
  const intro = entries.get("OEBPS/intro.xhtml") || "";
  const section = entries.get("OEBPS/section_01.xhtml") || "";

  assert.match(intro, /本期人物/);
  assert.match(intro, /讲者甲/);
  assert.match(section, /讲者甲/);
  assert.doesNotMatch(section, /发言人1/);
}

{
  const sample = buildSingleSpeakerSample({
    title: "没有人物名单",
    shownotesText: "这一期主要聊阅读和创作，没有显式人物名单。",
  });
  sample.sourceContext.trustedTitle = "没有人物名单";
  sample.sourceContext.canonicalEpisodeUrl = "https://www.xiaoyuzhoufm.com/episode/no-participants";
  const entries = await runHostedExportCase(sample);
  const intro = entries.get("OEBPS/intro.xhtml") || "";
  const section = entries.get("OEBPS/section_01.xhtml") || "";

  assert.doesNotMatch(intro, /本期人物/);
  assert.match(section, /发言人1/);
}

{
  const title = "边界测试：名单不完整";
  const firstSpeakerText = "我觉得这类节目最有意思的地方，是它会把私人感受整理成一种可以被重复进入的经验。";
  const secondSpeakerText = "但如果来源信息没有给全，我们就不该为了好看而把 generic speaker 强行命名。";
  const entries = await runHostedExportCase({
    title,
    sourceTitle: title,
    transcriptText: `发言人1：${firstSpeakerText} 发言人2：${secondSpeakerText}`,
    sourceContext: {
      sourceType: "xiaoyuzhou_episode",
      canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/boundary",
      trustedTitle: title,
      shownotesText: "主持人：讲者甲",
    },
    normalizedTranscript: {
      mode: "speaker_turns",
      speakerRegistry: [
        { speaker_slot: "发言人1", canonical_name: "发言人1", aliases: [], evidence: { turn_count: 24, speaker_label_hits: 0 } },
        { speaker_slot: "发言人2", canonical_name: "发言人2", aliases: [], evidence: { turn_count: 22, speaker_label_hits: 0 } },
      ],
      segments: [
        { speaker_slot: "发言人1", speaker: "发言人1", text: firstSpeakerText },
        { speaker_slot: "发言人2", speaker: "发言人2", text: secondSpeakerText },
      ],
      plainText: `发言人1：${firstSpeakerText}发言人2：${secondSpeakerText}`,
      dialogueWindows: [],
      stats: {
        named_speaker_count: 2,
      },
    },
    workingNotes: {
      title,
      summary: ["这是一个边界测试。"],
      sections: [
        {
          heading: "第一节",
          gist: "看 incomplete shownotes 是否保持保守",
          claims: ["这里不该强行把讲者甲塞给某个 speaker slot。"],
          evidence: [
            { speaker: "发言人1", text: firstSpeakerText },
            { speaker: "发言人2", text: secondSpeakerText },
          ],
          dialogue_windows: [],
          sparks: [
            { speaker: "发言人1", text: firstSpeakerText },
            { speaker: "发言人2", text: secondSpeakerText },
          ],
        },
      ],
    },
    bookletDraft: {
      title,
      sections: [
        {
          id: "section_1",
          heading: "第一节",
          intro: "看 incomplete shownotes 是否保持保守",
          claims: ["这里不该强行把讲者甲塞给某个 speaker slot。"],
          why: ["因为 shownotes 只给了单边信息，而 transcript 有两个 generic slots。"],
          butAlso: [],
          quotes: [
            { speaker: "发言人1", text: firstSpeakerText },
            { speaker: "发言人2", text: secondSpeakerText },
          ],
          dialogue_window_ids: [],
        },
      ],
    },
  });
  const intro = entries.get("OEBPS/intro.xhtml") || "";
  const section = entries.get("OEBPS/section_01.xhtml") || "";

  assert.doesNotMatch(intro, /本期人物/);
  assert.match(section, /发言人1/);
  assert.match(section, /发言人2/);
  assert.doesNotMatch(section, /(?:^|[>\\s])讲者甲：/);
}

console.log("hosted export parity: ok");
