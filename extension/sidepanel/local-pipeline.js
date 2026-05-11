import { DEFAULT_PROMPTS, buildPrompt } from "./prompts.js";
export { DEFAULT_LLM_SETTINGS } from "./llm-settings.js";
import {
  chooseArtifactTitle,
  isGenericSpeakerLabelValue,
  normalizeSpeakerLabel,
} from "./shared-text.js";
import { serializeSourceContextForPrompt } from "./source-import.js";
import { callJsonChatCompletion } from "./llm-client.js";
import { DEFAULT_LLM_SETTINGS } from "./llm-settings.js";

export const LLM_INPUT_MAX_CHARS = 80_000;
export const LONG_MATERIAL_HARD_CAP_CHARS = 400_000;
const LONG_MATERIAL_MIN_CHARS = 20_000;
const LONG_MATERIAL_TARGET_CHARS = 26_000;
const LONG_MATERIAL_MAX_CHARS = 30_000;
const LONG_MATERIAL_OVERLAP_RATIO = 0.05;
const LONG_MATERIAL_MIN_SECTIONS = 3;
const LONG_MATERIAL_MAX_SECTIONS = 10;
const SPEAKER_LABEL_PATTERN = "(?:发言人\\s*\\d+|speaker\\s*\\d+|[A-Za-z][A-Za-z0-9_-]{0,23}|[\\u4e00-\\u9fa5·]{1,12})";

function createLocalId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function cleanLine(input, maxLength = 180) {
  if (typeof input !== "string") {
    return "";
  }
  return input.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanBodyText(input, maxLength = 4_000) {
  if (typeof input !== "string") {
    return "";
  }
  const text = input
    .split(/\n{2,}/)
    .map((paragraph) => paragraph.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
  return text.slice(0, maxLength);
}

function cleanParagraph(input, maxLength = 800) {
  return cleanBodyText(input, maxLength);
}

function cleanMultilineBlock(input, maxLength = 4_000) {
  if (typeof input !== "string") {
    return "";
  }
  return input
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line, index, lines) => line || (index > 0 && index < lines.length - 1))
    .join("\n")
    .trim()
    .slice(0, maxLength);
}

function normalizeSourceHints(input = "") {
  if (typeof input === "string") {
    return {
      titleHint: cleanLine(input, 180),
      shownotesText: "",
    };
  }
  return {
    titleHint: cleanLine(input?.titleHint || input?.sourceTitleHint || input?.title, 180),
    shownotesText: cleanMultilineBlock(input?.shownotesText || input?.shownotes, 4_000),
  };
}

function buildSourceHintText(sourceHints = {}) {
  return [cleanLine(sourceHints?.titleHint, 180), cleanMultilineBlock(sourceHints?.shownotesText, 4_000)].filter(Boolean).join("\n");
}

function countLiteralOccurrences(text, needle) {
  if (!needle) {
    return 0;
  }
  return String(text || "").split(needle).length - 1;
}

function replaceAllLiteral(text, from, to) {
  if (!from || from === to) {
    return String(text || "");
  }
  return String(text || "").split(from).join(to);
}

function escapeRegExp(input) {
  return String(input || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function isLikelySpeakerName(input) {
  const candidate = cleanLine(input, 24);
  if (!candidate) {
    return false;
  }
  if (looksLikeTranscriptFragmentSpeakerName(candidate)) {
    return false;
  }
  if (/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(candidate)) {
    return true;
  }
  if (/^(?:[A-Za-z0-9_.-]{1,16}|[\u4e00-\u9fa5·]{1,8})@(?:[A-Za-z0-9_.-]{1,16}|[\u4e00-\u9fa5·]{1,12})$/u.test(candidate)) {
    return true;
  }
  if (!/^[\u4e00-\u9fa5·]{1,8}$/.test(candidate)) {
    return false;
  }
  return candidate.length <= 6;
}

function isLikelyMusicCueText(input) {
  const text = cleanLine(input, 200);
  if (!text) {
    return false;
  }
  if (/^[♪♫♬]/u.test(text)) {
    return true;
  }
  if (
    /^[\s【\[\(（]*(?:bgm|音乐|片头|片尾|片头曲|片尾曲|插曲|主题曲|jingle|opening|ending|op|ed|soundtrack|配乐)[^\w\u4e00-\u9fa5]*[\s】\]\)）]*$/iu.test(
      text,
    )
  ) {
    return true;
  }
  if (
    /^(?:bgm|音乐|片头|片尾|片头曲|片尾曲|插曲|主题曲|jingle|opening|ending|op|ed|soundtrack|配乐)[:：][^。！？!?，,]{0,24}$/iu.test(
      text,
    )
  ) {
    return true;
  }
  return false;
}

function looksLikeMusicLyricContinuation(input) {
  const text = cleanLine(input, 160);
  if (!text) {
    return false;
  }
  if (/[。！？!?]/.test(text)) {
    return false;
  }
  const cjkCount = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (cjkCount > 0) {
    return false;
  }
  const asciiCount = (text.match(/[A-Za-z]/g) || []).length;
  if (asciiCount < 8) {
    return false;
  }
  const wordCount = text.split(/\s+/).filter(Boolean).length;
  return wordCount > 1 && wordCount <= 12;
}

function isMusicSpeakerLabel(input) {
  const label = cleanLine(input, 24);
  if (!label) {
    return false;
  }
  return /^(?:音乐|bgm|片头|片尾|片头曲|片尾曲|插曲|主题曲|jingle|op|ed|music)$/iu.test(label);
}

function filterMusicSegments(segments = []) {
  const filtered = [];
  let removed = 0;
  let allowLyricContinuation = 0;
  for (const segment of segments || []) {
    const speaker = cleanLine(segment?.speaker, 24);
    const text = cleanLine(segment?.text, 200);
    const isCue = isMusicSpeakerLabel(speaker) || isLikelyMusicCueText(text);
    if (isCue) {
      removed += 1;
      allowLyricContinuation = 1;
      continue;
    }
    if (allowLyricContinuation && looksLikeMusicLyricContinuation(text)) {
      removed += 1;
      allowLyricContinuation = 0;
      continue;
    }
    allowLyricContinuation = 0;
    filtered.push(segment);
  }
  return { segments: filtered, removed };
}

function parseTranscriptTurns(transcriptText) {
  const lines = String(transcriptText || "").split(/\r?\n/);
  const turns = [];
  let current = null;
  const headerPattern = /^(发言人\s*\d+|speaker\s*\d+|主持人|嘉宾)\s+(\d{1,2}:\d{2}(?::\d{2})?)\s*$/i;
  const looseHeaderPattern = new RegExp(
    `^((?:发言人\\s*\\d+|speaker\\s*\\d+|主持人|嘉宾|${SPEAKER_LABEL_PATTERN}))\\s*[：:]\\s*(.*)$`,
    "iu",
  );
  const isExplicitLabel = (label) => /^(?:发言人\s*\d+|speaker\s*\d+|主持人|嘉宾)$/i.test(label);

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      continue;
    }
    const match = line.match(headerPattern);
    if (match) {
      if (current?.text) {
        turns.push(current);
      }
      current = {
        label: cleanLine(match[1], 40),
        timestamp: match[2],
        text: "",
      };
      continue;
    }
    const looseMatch = line.match(looseHeaderPattern);
    if (looseMatch) {
      const label = cleanLine(looseMatch[1], 40);
      const remainder = cleanLine(looseMatch[2], 1_200);
      if (label && (isExplicitLabel(label) || isLikelySpeakerName(label))) {
        if (current?.text) {
          turns.push(current);
        }
        current = {
          label,
          timestamp: "",
          text: remainder || "",
        };
        continue;
      }
    }
    if (!current) {
      continue;
    }
    current.text = current.text ? `${current.text} ${line}` : line;
  }
  if (current?.text) {
    turns.push(current);
  }
  return turns.filter((turn, index) => !isLikelyTrailingNonConversationTurn(turn, index, turns));
}

function dedupeSpeakerNames(names) {
  const seen = new Set();
  const output = [];
  for (const item of names || []) {
    const candidate = cleanLine(item, 24);
    const normalized = normalizeSpeakerLabel(candidate);
    if (!candidate || !normalized || seen.has(normalized) || !isLikelySpeakerName(candidate)) {
      continue;
    }
    seen.add(normalized);
    output.push(candidate);
  }
  return output;
}

function countDistinctSpeakerSlots(normalizedTranscript) {
  return new Set(
    (normalizedTranscript?.segments || [])
      .map((segment) => normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker))
      .filter(Boolean),
  ).size;
}

function isShortChineseSpeakerName(input) {
  return /^[\u4e00-\u9fa5·]{2,4}$/.test(cleanLine(input, 24));
}

function collapseRepeatedSpeakerNameTail(input) {
  return cleanLine(input, 24).replace(/([\u4e00-\u9fa5·A-Za-z])\1+$/u, "$1");
}

function looksLikeTranscriptFragmentSpeakerName(input) {
  const candidate = cleanLine(input, 24);
  if (!candidate) {
    return true;
  }
  if (candidate.length > 4 && /^[\u4e00-\u9fa5·]+$/u.test(candidate)) {
    return true;
  }
  if (
    /(?:我是|我叫|大家好|欢迎来到|有话说|先看|看了|最近|然后|这个|那个|节目|播客|电影|片子|推荐|介绍一下|展开说一下|说一下|聊一下|自我说一下|自己看|差不多是|差不多|举个例子|举例子|比如说)/u.test(
      candidate,
    )
  ) {
    return true;
  }
  if (/(?:的|了|吗|吧|呀|呢|啊|哦)$/u.test(candidate)) {
    return true;
  }
  return false;
}

function isClearlyNonNameAliasCandidate(input) {
  const candidate = cleanLine(input, 24);
  if (!candidate) {
    return true;
  }
  if (looksLikeTranscriptFragmentSpeakerName(candidate)) {
    return true;
  }
  if (/^(哈){2,}|^(呵){2,}|^(嘿){2,}$/u.test(candidate)) {
    return true;
  }
  if (/^(哎呀|哎哟|诶|欸|呃|嗯|啊|哦)$/u.test(candidate)) {
    return true;
  }
  return false;
}

function countStrongSpeakerNameMentions(text, candidate) {
  const cleanedCandidate = cleanLine(candidate, 24);
  if (!cleanedCandidate) {
    return 0;
  }
  const patterns = [
    new RegExp(`(?:有请|请出|邀请到|跟|和|找|聊|对谈|搜|谢谢|感谢|我是|我叫|他叫|她叫|他是|她是)\\s*${escapeRegExp(cleanedCandidate)}(?=[来聊做客分享和以及一起，,。.!?？]|$)`, "g"),
    new RegExp(`${escapeRegExp(cleanedCandidate)}(?=因为最近|老师|本人|是一个|在巡演|来聊|做客|分享|的专场|这个专场)`, "g"),
  ];
  return patterns.reduce((count, pattern) => count + ([...String(text || "").matchAll(pattern)].length), 0);
}

function countSpeakerLikeNameMentions(text, candidate) {
  const cleanedCandidate = cleanLine(candidate, 24);
  if (!cleanedCandidate) {
    return 0;
  }
  const escapedCandidate = escapeRegExp(cleanedCandidate);
  const speakerVerbs = "(?:指出|提到|认为|观察到|分析|分享|解释|总结|坦言|强调|补充|回应|觉得|表示|直言|感叹|说|讲|聊|描述|批评)";
  const patterns = [
    new RegExp(`"speaker"\\s*:\\s*"${escapedCandidate}"`, "g"),
    new RegExp(`(?:^|[\\s\\n\\r\\t"'“”‘’（(【\\[，,。！？!?；;、]|[和与及、/])${escapedCandidate}(?=(?:\\s*[：:]|${speakerVerbs}))`, "gu"),
  ];
  return patterns.reduce((count, pattern) => count + ([...String(text || "").matchAll(pattern)].length), 0);
}

function differsByOneCharacter(left, right) {
  if (!left || !right || left.length !== right.length) {
    return false;
  }
  let diffCount = 0;
  for (let index = 0; index < left.length; index += 1) {
    if (left[index] === right[index]) {
      continue;
    }
    diffCount += 1;
    if (diffCount > 1) {
      return false;
    }
  }
  return diffCount === 1;
}

function looksLikeSpeakerAliasVariant(candidate, canonical) {
  const left = cleanLine(candidate, 24);
  const right = cleanLine(canonical, 24);
  if (!left || !right || left === right) {
    return false;
  }
  if (!isShortChineseSpeakerName(left) || !isShortChineseSpeakerName(right)) {
    return false;
  }
  const collapsedLeft = collapseRepeatedSpeakerNameTail(left);
  if (collapsedLeft === right && left !== right) {
    return true;
  }
  if (collapsedLeft.length === right.length && collapsedLeft.slice(1) === right.slice(1) && differsByOneCharacter(collapsedLeft, right)) {
    return true;
  }
  if (left.length === right.length) {
    const sharedPrefix = left.slice(0, -1) === right.slice(0, -1);
    const sharedSuffix = left.slice(1) === right.slice(1);
    if ((sharedPrefix || sharedSuffix) && differsByOneCharacter(left, right)) {
      return true;
    }
  }
  return false;
}

function scoreCanonicalSpeakerName(name, { titleHint = "", sourceText = "", targetText = "", speakerMap = new Map() } = {}) {
  const candidate = cleanLine(name, 24);
  if (!candidate) {
    return -1;
  }
  let score = 0;
  const sourceHintText = buildSourceHintText({ titleHint, shownotesText: targetText });
  const titleHits = countLiteralOccurrences(titleHint, candidate);
  const sourceHintHits = countLiteralOccurrences(sourceHintText, candidate);
  const registryBacked = [...speakerMap.values()].some((value) => cleanLine(value, 24) === candidate);
  const strongMentions = countStrongSpeakerNameMentions(sourceText, candidate);
  const literalHits = countLiteralOccurrences(sourceText, candidate);
  if (sourceHintHits > 0) {
    score += 20;
  }
  if (titleHits > 0) {
    score += 18;
  }
  if (registryBacked) {
    score += 12;
  }
  if (strongMentions > 0) {
    score += strongMentions * 12;
  }
  if (!isShortChineseSpeakerName(candidate)) {
    score += literalHits * 6;
  } else if (titleHits > 0 || registryBacked || strongMentions > 0) {
    score += literalHits * 2;
  }
  return score;
}

function preferTranscriptBackedSpeakerName(candidate, sourceText = "") {
  const cleanedCandidate = cleanLine(candidate, 24);
  if (!cleanedCandidate) {
    return cleanedCandidate;
  }
  if (/^[\u4e00-\u9fa5·]$/u.test(cleanedCandidate)) {
    const doubledVariant = `${cleanedCandidate}${cleanedCandidate}`;
    const originalLiteralHits = countLiteralOccurrences(sourceText, cleanedCandidate);
    const originalStrongHits = countStrongSpeakerNameMentions(sourceText, cleanedCandidate);
    const doubledLiteralHits = countLiteralOccurrences(sourceText, doubledVariant);
    const doubledStrongHits = countStrongSpeakerNameMentions(sourceText, doubledVariant);
    const standaloneOriginalHits = Math.max(0, originalLiteralHits - doubledLiteralHits * 2);
    const transcriptStronglyPrefersDoubledVariant =
      doubledStrongHits > originalStrongHits ||
      doubledLiteralHits >= 3 ||
      (doubledLiteralHits >= 2 && standaloneOriginalHits <= 1) ||
      (doubledStrongHits > 0 && doubledLiteralHits >= originalLiteralHits);
    return transcriptStronglyPrefersDoubledVariant ? doubledVariant : cleanedCandidate;
  }
  if (!isShortChineseSpeakerName(cleanedCandidate)) {
    return cleanedCandidate;
  }
  const collapsedCandidate = collapseRepeatedSpeakerNameTail(cleanedCandidate);
  const suffix = collapsedCandidate.slice(1);
  if (!suffix) {
    return cleanedCandidate;
  }
  const transcriptVariants = String(sourceText || "").match(new RegExp(`[\\u4e00-\\u9fa5·]${escapeRegExp(suffix)}`, "g")) || [];
  const variants = dedupeSpeakerNames([cleanedCandidate, ...transcriptVariants]).filter(
    (name) => !isClearlyNonNameAliasCandidate(name) && looksLikeSpeakerAliasVariant(name, cleanedCandidate),
  );
  if (variants.length < 2) {
    return cleanedCandidate;
  }

  const scoreVariant = (name) => {
    const literalHits = countLiteralOccurrences(sourceText, name);
    const strongHits = countStrongSpeakerNameMentions(sourceText, name);
    return {
      name,
      literalHits,
      strongHits,
      score: strongHits * 10 + literalHits * 3,
    };
  };

  const ranked = variants
    .map(scoreVariant)
    .sort((left, right) => right.score - left.score || right.strongHits - left.strongHits || right.literalHits - left.literalHits);
  const preferred = ranked[0];
  const original = ranked.find((entry) => entry.name === cleanedCandidate) || scoreVariant(cleanedCandidate);
  const transcriptStronglyPrefersVariant =
    preferred.name !== cleanedCandidate &&
    (preferred.strongHits > original.strongHits ||
      preferred.literalHits >= Math.max(2, original.literalHits + 2) ||
      (original.literalHits > 0 ? preferred.literalHits >= original.literalHits * 2 : preferred.literalHits >= 2));

  return transcriptStronglyPrefersVariant ? preferred.name : cleanedCandidate;
}

function extractSelfIntroNames(text) {
  const opening = String(text || "").slice(0, 220).trim();
  const patterns = [
    /(?:^|[，,。！？.!?])\s*(?:hello|hi)?\s*(?:大家好[，,\s]*)?我(?:是|叫)\s*([A-Za-z\u4e00-\u9fa5·]{1,16})(?=[，,。！？.!?]|$)/gi,
    /(?:^|[，,。！？.!?])\s*(?:大家好[，,\s]*)?我是\s*([A-Za-z][A-Za-z0-9_-]{1,15}|[\u4e00-\u9fa5·]{1,12})(?=[，,。！？.!?]|$)/gi,
    /(?:^|[，,。！？.!?])\s*(?:大家好[，,\s]*)?我(?!们)\s*([A-Za-z][A-Za-z0-9_-]{1,15})(?=[，,。！？.!?]|$)/gi,
  ];
  const matches = [];
  for (const pattern of patterns) {
    for (const match of opening.matchAll(pattern)) {
      matches.push(cleanLine(match[1], 24));
    }
  }
  return dedupeSpeakerNames(matches);
}

function extractIntroducedNames(text) {
  const opening = String(text || "").slice(0, 260).trim();
  const patterns = [
    /(?:我们先)?有请\s*([A-Za-z\u4e00-\u9fa5·]{1,16})(?=来|进来|聊|做客|分享|和|以及|一起|，|,|。|$)/gi,
    /请出\s*([A-Za-z\u4e00-\u9fa5·]{1,16})(?=来|进来|聊|做客|分享|和|以及|一起|，|,|。|$)/gi,
    /邀请到\s*([A-Za-z\u4e00-\u9fa5·]{1,16})(?=来|进来|聊|做客|分享|和|以及|一起|，|,|。|$)/gi,
    /要不\s*([A-Za-z\u4e00-\u9fa5·]{1,16})\s*(?=来介绍一下|来展开说一下|来讲讲|来说说|来聊聊|来分享|先来介绍一下|先来展开说一下)/gi,
    /([A-Za-z\u4e00-\u9fa5·]{1,16})\s*要不你\s*(?=展开说一下|介绍一下|讲讲|说说|聊聊|分享一下)/gi,
    /让\s*([A-Za-z\u4e00-\u9fa5·]{1,16})\s*(?=来介绍一下|来展开说一下|来讲讲|来说说|来聊聊|来分享)/gi,
    /要不\s*([A-Za-z\u4e00-\u9fa5·]{1,16})\s*进来/gi,
    /(?:还是|让|那就|就让)?\s*([A-Za-z\u4e00-\u9fa5·]{1,16})\s*(?=先说|先来|先讲|压轴|大举手)/gi,
  ];
  const matches = [];
  for (const pattern of patterns) {
    for (const match of opening.matchAll(pattern)) {
      matches.push(cleanLine(match[1], 24).replace(/(?:来|聊|做客|分享|和|以及|一起)$/u, ""));
    }
  }
  return dedupeSpeakerNames(matches);
}

function cleanShownotesLabelLine(line) {
  return cleanLine(String(line || "").replace(/^[\s>*#\-•·\u{1F300}-\u{1FAFF}\uFE0F]+/gu, ""), 180);
}

function normalizeSourceSpeakerCandidate(input) {
  return cleanLine(String(input || "").replace(/^[“"'「『《【\[(]+|[”"'」』》】\])]+$/gu, ""), 24);
}

function looksLikeSourceSpeakerDisplayName(input) {
  const candidate = normalizeSourceSpeakerCandidate(input);
  if (!candidate) {
    return false;
  }
  if (looksLikeTranscriptFragmentSpeakerName(candidate)) {
    return false;
  }
  if (/[：:]/u.test(candidate)) {
    return false;
  }
  if (!candidate.includes("@") && /(?:经理|投资|主播|创始人|制片|导演|作者|学者|律师|记者|教授|老师|医生|总监|分析师|研究员|合伙人|总裁|半个主播)/u.test(candidate)) {
    return false;
  }
  return /^[A-Za-z0-9_.@\-·\u4e00-\u9fa5]{1,24}$/u.test(candidate);
}

function parseSourceSpeakerNamesFromValue(input) {
  const value = cleanLine(input, 120);
  if (!value) {
    return [];
  }
  const slashParts = value
    .split(/[、/／&＆]|(?:\s+和\s+)|(?:\s+and\s+)/iu)
    .map((item) => normalizeSourceSpeakerCandidate(item))
    .filter(Boolean);
  if (slashParts.length > 1) {
    return dedupeSpeakerNames(slashParts.filter((item) => looksLikeSourceSpeakerDisplayName(item))).slice(0, 6);
  }
  const commaParts = value
    .split(/[，,]/u)
    .map((item) => normalizeSourceSpeakerCandidate(item))
    .filter(Boolean);
  if (commaParts.length > 1 && commaParts.every((item) => looksLikeSourceSpeakerDisplayName(item))) {
    return dedupeSpeakerNames(commaParts).slice(0, 6);
  }
  const firstChunk = normalizeSourceSpeakerCandidate(value.split(/[，,、/／&＆｜|；;]/u)[0] || value);
  return looksLikeSourceSpeakerDisplayName(firstChunk) ? [firstChunk] : [];
}

function extractGuestValuesFromTitle(titleHint, transcriptText) {
  const titleLine =
    cleanLine(titleHint, 180) ||
    String(transcriptText || "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line && !isLikelyTranscriptMetadataLine(line)) ||
    "";
  if (!titleLine) {
    return [];
  }

  const names = [];
  const guestMatch = titleLine.match(/嘉宾[:：]\s*([A-Za-z\u4e00-\u9fa5·、，,\/\s]{1,40})/i);
  if (guestMatch?.[1]) {
    names.push(
      ...guestMatch[1]
        .split(/[、，,\/]/)
        .map((item) => cleanLine(item, 24))
        .filter(Boolean),
    );
  }

  const conversationMatch = titleLine.match(/对谈\s*([A-Za-z\u4e00-\u9fa5·]{1,16})/i);
  if (conversationMatch?.[1]) {
    names.push(conversationMatch[1]);
  }

  return names;
}

function extractGuestValuesFromShownotes(shownotesText) {
  const lines = cleanMultilineBlock(shownotesText, 4_000)
    .split(/\r?\n/)
    .map((line) => cleanShownotesLabelLine(line))
    .filter(Boolean);
  const values = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const inlineMatch = line.match(/^(?:本期人物|本期主播|主播|主持人|嘉宾|本期嘉宾|host|hosts?|guest|guests?)\s*[:：]\s*(.+)$/iu);
    if (inlineMatch?.[1]) {
      values.push(cleanLine(inlineMatch[1], 120));
      continue;
    }
    if (/^(?:本期人物|本期主播|主播|主持人|嘉宾|本期嘉宾|host|hosts?|guest|guests?)$/iu.test(line)) {
      const nextLine = cleanShownotesLabelLine(lines[index + 1] || "");
      if (nextLine) {
        values.push(cleanLine(nextLine, 120));
      }
    }
  }
  return values;
}

function extractSpeakerNamesFromSourceHints(sourceHints, transcriptText = "") {
  const normalizedHints = normalizeSourceHints(sourceHints);
  const names = [
    ...extractGuestValuesFromTitle(normalizedHints.titleHint, transcriptText).flatMap((value) => parseSourceSpeakerNamesFromValue(value)),
    ...extractGuestValuesFromShownotes(normalizedHints.shownotesText).flatMap((value) => parseSourceSpeakerNamesFromValue(value)),
  ];
  return dedupeSpeakerNames(names.map((name) => preferTranscriptBackedSpeakerName(name, transcriptText)));
}

function collectDistinctTurnLabels(turns, startIndex, limit, resolved) {
  const labels = [];
  const seen = new Set();
  for (let index = startIndex; index < turns.length && labels.length < limit; index += 1) {
    const normalized = normalizeSpeakerLabel(turns[index]?.label);
    if (!normalized || seen.has(normalized) || resolved.has(normalized)) {
      continue;
    }
    seen.add(normalized);
    labels.push(normalized);
  }
  return labels;
}

function assignNamesToLabels(resolved, labels, names, sourceText = "") {
  const nextResolved = new Map(resolved);
  for (let index = 0; index < labels.length && index < names.length; index += 1) {
    const label = labels[index];
    const name = cleanLine(names[index], 24);
    if (!label || !name || nextResolved.has(label) || !isLikelySpeakerName(name)) {
      continue;
    }
    nextResolved.set(label, name);
  }
  return nextResolved;
}

function findLikelyIntroducedLabel(turns, startIndex, resolved) {
  let fallback = "";
  for (let index = startIndex + 1; index < turns.length && index <= startIndex + 8; index += 1) {
    const turn = turns[index];
    const normalized = normalizeSpeakerLabel(turn?.label);
    if (!normalized || resolved.has(normalized)) {
      continue;
    }
    if (!fallback) {
      fallback = normalized;
    }
    if (cleanLine(turn?.text, 180).length >= 12) {
      return normalized;
    }
  }
  return fallback;
}

function findGuestMentionCandidates(text) {
  const opening = String(text || "").slice(0, 320).trim();
  const patterns = [
    /跟\s*([A-Za-z\u4e00-\u9fa5·]{1,16})\s*聊/gi,
    /谢谢\s*([A-Za-z\u4e00-\u9fa5·]{1,16})/gi,
    /感谢\s*([A-Za-z\u4e00-\u9fa5·]{1,16})/gi,
    /搜\s*([A-Za-z\u4e00-\u9fa5·]{1,16})/gi,
    /([A-Za-z\u4e00-\u9fa5·]{1,16})\s*因为最近/gi,
  ];
  const matches = [];
  for (const pattern of patterns) {
    for (const match of opening.matchAll(pattern)) {
      matches.push(match[1]);
    }
  }
  return dedupeSpeakerNames(matches);
}

function findNearbyGuestName(turns, startIndex, fallbackName) {
  for (let index = startIndex; index < turns.length && index <= startIndex + 10; index += 1) {
    const names = findGuestMentionCandidates(turns[index]?.text);
    if (names.length === 1) {
      return names[0];
    }
  }
  return fallbackName;
}

function isSingleSpeakerTranscript(turns = []) {
  const labels = new Set();
  for (const turn of turns || []) {
    const normalized = normalizeSpeakerLabel(turn?.label);
    if (normalized) {
      labels.add(normalized);
    }
    if (labels.size > 1) {
      return false;
    }
  }
  return labels.size <= 1;
}

function buildSpeakerMapFromTranscript(transcriptText, sourceHints = "") {
  const turns = parseTranscriptTurns(transcriptText);
  const singleSpeaker = isSingleSpeakerTranscript(turns);
  let resolved = new Map();
  const normalizedHints = normalizeSourceHints(sourceHints);
  const guestNames = extractSpeakerNamesFromSourceHints(normalizedHints, transcriptText);

  for (const turn of turns.slice(0, 20)) {
    const normalizedLabel = normalizeSpeakerLabel(turn.label);
    if (!normalizedLabel || resolved.has(normalizedLabel)) {
      continue;
    }
    const introNames = extractSelfIntroNames(turn.text);
    if (introNames.length === 1) {
      resolved.set(normalizedLabel, cleanLine(introNames[0], 24));
    }
  }

  if (!singleSpeaker) {
    for (let index = 0; index < turns.length && index < 20; index += 1) {
      const introNames = extractSelfIntroNames(turns[index].text);
      if (introNames.length < 2) {
        continue;
      }
      const labels = collectDistinctTurnLabels(turns, index, introNames.length, resolved);
      resolved = assignNamesToLabels(resolved, labels, introNames, transcriptText);
    }

    for (let index = 0; index < turns.length && index < 20; index += 1) {
      const introducedNames = extractIntroducedNames(turns[index].text);
      if (introducedNames.length !== 1) {
        continue;
      }
      if ([...resolved.values()].includes(introducedNames[0])) {
        continue;
      }
      const label = findLikelyIntroducedLabel(turns, index, resolved);
      if (!label || resolved.has(label)) {
        continue;
      }
      const titleGuestName =
        guestNames.length === 1 && ![...resolved.values()].includes(guestNames[0]) ? guestNames[0] : "";
      const preferredGuestName = preferTranscriptBackedSpeakerName(titleGuestName || introducedNames[0], transcriptText);
      if (titleGuestName) {
        resolved.set(label, preferredGuestName);
        continue;
      }
      const nearbyGuestName = preferTranscriptBackedSpeakerName(findNearbyGuestName(turns, index, preferredGuestName), transcriptText);
      const nearbyLooksLikeAlias =
        nearbyGuestName === preferredGuestName ||
        looksLikeSpeakerAliasVariant(nearbyGuestName, preferredGuestName) ||
        looksLikeSpeakerAliasVariant(preferredGuestName, nearbyGuestName);
      resolved.set(label, nearbyLooksLikeAlias ? nearbyGuestName : preferredGuestName);
    }
  }

  if (guestNames.length === 1) {
    const unresolvedLabels = collectDistinctTurnLabels(turns.slice(0, 20), 0, 20, resolved);
    if (unresolvedLabels.length === 1 && ![...resolved.values()].includes(guestNames[0])) {
      resolved.set(unresolvedLabels[0], preferTranscriptBackedSpeakerName(guestNames[0], transcriptText));
    }
  }

  return resolved;
}

function buildSpeakerRegistryAliasMap({ titleHint = "", shownotesText = "", sourceText = "", speakerMap = new Map(), segments = [] } = {}) {
  const canonicalNames = dedupeSpeakerNames([
    ...extractSpeakerNamesFromSourceHints({ titleHint, shownotesText }, sourceText),
    ...[...speakerMap.values()].map((name) => cleanLine(name, 24)),
    ...(segments || []).map((segment) => cleanLine(segment?.speaker, 24)),
  ]);
  const trustedCanonicalNames = new Set([
    ...extractSpeakerNamesFromSourceHints({ titleHint, shownotesText }, sourceText),
    ...[...speakerMap.values()].map((name) => cleanLine(name, 24)),
  ].map((name) => cleanLine(name, 24)).filter(Boolean));
  const aliasMap = new Map();

  for (const candidate of canonicalNames) {
    for (const canonical of canonicalNames) {
      if (!candidate || !canonical || candidate === canonical) {
        continue;
      }
      if (!looksLikeSpeakerAliasVariant(candidate, canonical)) {
        continue;
      }
      const canonicalScore = scoreCanonicalSpeakerName(canonical, { titleHint, sourceText, targetText: shownotesText, speakerMap });
      const candidateScore = scoreCanonicalSpeakerName(candidate, { titleHint, sourceText, targetText: shownotesText, speakerMap });
      const canonicalIsTrusted = trustedCanonicalNames.has(cleanLine(canonical, 24));
      const candidateIsTrusted = trustedCanonicalNames.has(cleanLine(candidate, 24));
      const canonicalCount = countLiteralOccurrences(sourceText, canonical);
      const candidateCount = countLiteralOccurrences(sourceText, candidate);
      const strongSourcePreference =
        canonicalCount >= Math.max(2, candidateCount + 2) ||
        (candidateCount > 0 ? canonicalCount >= candidateCount * 2 : canonicalCount >= 2);

      if ((canonicalIsTrusted && !candidateIsTrusted) || strongSourcePreference || canonicalScore >= candidateScore + 8) {
        aliasMap.set(candidate, canonical);
      }
    }
  }

  return flattenSpeakerAliasMap(aliasMap);
}

function buildSpeakerRegistry({ segments = [], titleHint = "", shownotesText = "", sourceText = "", speakerMap = new Map() } = {}) {
  const aliasMap = buildSpeakerRegistryAliasMap({ titleHint, shownotesText, sourceText, speakerMap, segments });
  const registry = new Map();

  const ensureEntry = (slot) => {
    const normalizedSlot = normalizeSpeakerLabel(slot);
    if (!normalizedSlot) {
      return null;
    }
    if (!registry.has(normalizedSlot)) {
      registry.set(normalizedSlot, {
        speaker_slot: normalizedSlot,
        observed_names: new Map(),
        turn_count: 0,
      });
    }
    return registry.get(normalizedSlot);
  };

  for (const segment of segments || []) {
    const entry = ensureEntry(segment?.speaker_slot || segment?.speaker);
    if (!entry) {
      continue;
    }
    entry.turn_count += 1;
    const observedName = cleanLine(segment?.speaker, 24);
    if (observedName && !isGenericSpeakerLabelValue(observedName)) {
      entry.observed_names.set(observedName, (entry.observed_names.get(observedName) || 0) + 1);
    }
  }

  for (const [slot, name] of speakerMap.entries()) {
    const entry = ensureEntry(slot);
    if (!entry) {
      continue;
    }
    const observedName = cleanLine(name, 24);
    if (observedName) {
      entry.observed_names.set(observedName, (entry.observed_names.get(observedName) || 0) + 2);
    }
  }

  return [...registry.values()].map((entry) => {
    const observedNames = [...entry.observed_names.keys()];
    const canonicalCandidates = observedNames.length ? observedNames : [entry.speaker_slot];
    const canonical_name = canonicalCandidates
      .map((name) => {
        const canonicalized = canonicalizeNamesInText(name, aliasMap);
        return /^[\u4e00-\u9fa5·]$/u.test(canonicalized) ? preferTranscriptBackedSpeakerName(canonicalized, sourceText) : canonicalized;
      })
      .sort(
        (left, right) =>
          scoreCanonicalSpeakerName(right, { titleHint, sourceText, targetText: shownotesText, speakerMap }) -
          scoreCanonicalSpeakerName(left, { titleHint, sourceText, targetText: shownotesText, speakerMap }),
      )[0] || entry.speaker_slot;
    const inferredAliases = /^[\u4e00-\u9fa5·]{2,8}$/.test(canonical_name)
      ? dedupeSpeakerNames(sourceText.match(new RegExp(`[\\u4e00-\\u9fa5·]${escapeRegExp(canonical_name.slice(1))}`, "g")) || [])
          .filter((name) => !isClearlyNonNameAliasCandidate(name) && looksLikeSpeakerAliasVariant(name, canonical_name) && countStrongSpeakerNameMentions(sourceText, name) > 0)
      : [];
    const aliases = dedupeSpeakerNames([...observedNames, ...inferredAliases])
      .map((name) => cleanLine(name, 24))
      .filter((name) => name && name !== canonical_name);
    const title_hits = countLiteralOccurrences(titleHint, canonical_name);
    const transcript_text_hits = countLiteralOccurrences(sourceText, canonical_name);
    return {
      speaker_slot: entry.speaker_slot,
      canonical_name,
      aliases,
      evidence: {
        title_hits,
        speaker_label_hits: [...entry.observed_names.values()].reduce((sum, value) => sum + value, 0),
        transcript_text_hits,
        turn_count: entry.turn_count,
      },
      confidence: Math.min(0.99, Number(((title_hits > 0 ? 0.3 : 0.1) + Math.min(transcript_text_hits, 20) * 0.03 + Math.min(entry.turn_count, 12) * 0.02).toFixed(2))),
    };
  });
}

function summarizeSpeakerSlotSignal(segments = []) {
  const lengths = (segments || []).map((segment) => cleanLine(segment?.text, 1_200).length);
  const sorted = [...lengths].sort((left, right) => left - right);
  return {
    turnCount: segments.length,
    shortTurnCount: lengths.filter((length) => length <= 12).length,
    asciiHeavyTurnCount: (segments || []).filter((segment) => (String(segment?.text || "").match(/[A-Za-z]/g) || []).length >= 20).length,
    medianLength: sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0,
  };
}

function shouldSuppressResidualGenericSpeakerEntry(entry, segments = []) {
  const canonical = cleanLine(entry?.canonical_name || entry?.speaker_slot, 24);
  if (!isGenericSpeakerLabelValue(canonical)) {
    return false;
  }
  const aliases = entry?.aliases || [];
  if (aliases.length) {
    return false;
  }
  const signal = summarizeSpeakerSlotSignal(segments);
  if (!signal.turnCount || signal.turnCount > 30) {
    return false;
  }
  const shortTurnRatio = signal.shortTurnCount / signal.turnCount;
  const hasMostlyFragmentedTurns = signal.medianLength <= 16 && shortTurnRatio >= 0.45;
  const hasRepeatedTranscriptNoise = signal.asciiHeavyTurnCount >= 2;
  return hasMostlyFragmentedTurns && hasRepeatedTranscriptNoise;
}

function suppressResidualGenericSpeakerSlots(segments = [], speakerRegistry = []) {
  if (!segments.length || !speakerRegistry.length) {
    return { segments, speakerRegistry };
  }
  const segmentsBySlot = new Map();
  for (const segment of segments || []) {
    const slot = normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker);
    if (!slot) {
      continue;
    }
    if (!segmentsBySlot.has(slot)) {
      segmentsBySlot.set(slot, []);
    }
    segmentsBySlot.get(slot).push(segment);
  }
  const suppressedSlots = new Set(
    (speakerRegistry || [])
      .filter((entry) => shouldSuppressResidualGenericSpeakerEntry(entry, segmentsBySlot.get(normalizeSpeakerLabel(entry?.speaker_slot)) || []))
      .map((entry) => normalizeSpeakerLabel(entry?.speaker_slot))
      .filter(Boolean),
  );
  if (!suppressedSlots.size) {
    return { segments, speakerRegistry };
  }
  return {
    segments: (segments || []).filter((segment) => !suppressedSlots.has(normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker))),
    speakerRegistry: (speakerRegistry || []).filter((entry) => !suppressedSlots.has(normalizeSpeakerLabel(entry?.speaker_slot))),
  };
}

function buildSpeakerMapFromSpeakerRegistry(speakerRegistry = []) {
  const speakerMap = new Map();
  for (const entry of speakerRegistry || []) {
    const canonical = cleanLine(entry?.canonical_name, 24);
    const slot = normalizeSpeakerLabel(entry?.speaker_slot);
    if (slot && canonical) {
      speakerMap.set(slot, canonical);
    }
    if (canonical) {
      speakerMap.set(normalizeSpeakerLabel(canonical), canonical);
    }
    for (const alias of entry?.aliases || []) {
      const normalizedAlias = normalizeSpeakerLabel(alias);
      if (normalizedAlias && canonical) {
        speakerMap.set(normalizedAlias, canonical);
      }
    }
  }
  return speakerMap;
}

function buildSpeakerHintsTextFromRegistry(speakerRegistry = []) {
  if (!speakerRegistry.length) {
    return "未从 transcript 中稳定识别出 speaker 名字。若无法判断，请保留原 speaker 标签。";
  }
  return [
    "以下是本次 transcript 的 speaker registry（canonical names 已预先决议）：",
    ...speakerRegistry.map((entry) => {
      const aliases = entry.aliases?.length ? ` (aliases: ${entry.aliases.join(" / ")})` : "";
      return `- ${entry.speaker_slot} -> ${entry.canonical_name}${aliases}`;
    }),
  ].join("\n");
}

function isLikelyTrailingNonConversationTurn(turn, index, turns) {
  const label = cleanLine(turn?.label, 40);
  const text = cleanLine(turn?.text, 1_200);
  if (!isGenericSpeakerLabelValue(label) || !text) {
    return false;
  }
  if (index < Math.max(0, turns.length - 3)) {
    return false;
  }
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  const cjkCount = (text.match(/[\u4e00-\u9fa5]/g) || []).length;
  if (latinCount < 40 || cjkCount > 10) {
    return false;
  }
  if (!/(gravity|darling|sorry eyes|mama|coffee|sing it back|don'?t be sad)/i.test(text)) {
    return false;
  }
  return true;
}

export function previewSpeakerMap(transcriptText, sourceHints = "") {
  const normalized = normalizeTranscriptInput(transcriptText, sourceHints);
  return Object.fromEntries(buildSpeakerMapFromSpeakerRegistry(normalized.speakerRegistry));
}

export function previewSpeakerRegistry(transcriptText, sourceHints = "") {
  return normalizeTranscriptInput(transcriptText, sourceHints).speakerRegistry;
}

export function previewDialogueWindows(transcriptText, sourceHints = "") {
  return normalizeTranscriptInput(transcriptText, sourceHints).dialogueWindows;
}

function isLikelyTranscriptMetadataLine(line) {
  const text = cleanLine(line, 240);
  if (!text) {
    return true;
  }
  if (/^(keywords?|transcript)\s*:?\s*$/i.test(text)) {
    return true;
  }
  if (/^\d{4}[-年/]\d{1,2}[-月/]\d{1,2}/.test(text)) {
    return true;
  }
  if (/^\d{4}年\d{1,2}月\d{1,2}日/.test(text)) {
    return true;
  }
  if (/^\d{4}-\d{2}-\d{2}.*\|\d/.test(text)) {
    return true;
  }
  return false;
}

function splitTranscriptParagraphs(transcriptText) {
  return String(transcriptText || "")
    .split(/\n{2,}/)
    .map((block) =>
      block
        .split(/\r?\n/)
        .map((line) => cleanLine(line, 400))
        .filter(Boolean)
        .join(" "),
    )
    .filter(Boolean)
    .filter((block) => !isLikelyTranscriptMetadataLine(block));
}

function isTopicShiftCue(text) {
  const candidate = cleanLine(text, 200);
  if (!candidate) {
    return false;
  }
  if (/^(?:接下来|下面|然后|再说|再聊|换个话题|转到|回到|说回|继续聊|另一个|另外|还有一个|最后|总结|我们聊|我们说|这一部分|下一段)/u.test(candidate)) {
    return true;
  }
  if (/^第[一二三四五六七八九十\d]+(?:个|部分|点|章|节|段)/u.test(candidate)) {
    return true;
  }
  if (/^回到刚才|回到刚刚|回到上面|说到这里/u.test(candidate)) {
    return true;
  }
  return false;
}

function estimateSegmentChars(segment) {
  return formatNormalizedSegment(segment).length + 2;
}

function sumSegmentChars(segments) {
  return (segments || []).reduce((sum, segment) => sum + estimateSegmentChars(segment), 0);
}

function sliceOverlapSegments(segments, overlapChars) {
  if (!segments.length || overlapChars <= 0) {
    return [];
  }
  const output = [];
  let size = 0;
  for (let index = segments.length - 1; index >= 0; index -= 1) {
    const seg = segments[index];
    const segChars = estimateSegmentChars(seg);
    if (output.length && size + segChars > overlapChars) {
      break;
    }
    output.unshift(seg);
    size += segChars;
  }
  return output;
}

function buildTopicChunksFromSegments(segments, options = {}) {
  const minChars = Number(options.minChars || LONG_MATERIAL_MIN_CHARS);
  const targetChars = Number(options.targetChars || LONG_MATERIAL_TARGET_CHARS);
  const maxChars = Number(options.maxChars || LONG_MATERIAL_MAX_CHARS);
  const overlapChars = Math.round(targetChars * (options.overlapRatio ?? LONG_MATERIAL_OVERLAP_RATIO));

  const chunks = [];
  let current = [];
  let currentChars = 0;
  let lastBoundaryIndex = -1;

  const pushChunk = (splitIndex) => {
    if (!splitIndex || splitIndex <= 0) {
      return;
    }
    const chunkSegments = current.slice(0, splitIndex);
    if (!chunkSegments.length) {
      return;
    }
    const overlapSegments = sliceOverlapSegments(chunkSegments, overlapChars);
    chunks.push(chunkSegments);
    const remaining = current.slice(splitIndex);
    current = overlapSegments.length ? [...overlapSegments, ...remaining] : remaining;
    currentChars = sumSegmentChars(current);
    lastBoundaryIndex = -1;
  };

  for (const segment of segments || []) {
    const segChars = estimateSegmentChars(segment);
    current.push(segment);
    currentChars += segChars;
    if (currentChars >= minChars && isTopicShiftCue(segment.text)) {
      lastBoundaryIndex = current.length;
    }
    if (currentChars >= targetChars && lastBoundaryIndex > 0) {
      pushChunk(lastBoundaryIndex);
      continue;
    }
    if (currentChars >= maxChars) {
      pushChunk(current.length);
    }
  }

  if (current.length) {
    chunks.push(current);
  }

  return chunks.filter((chunk) => chunk.length);
}

function formatNormalizedSegment(segment) {
  const header = [segment.speaker, segment.timestamp].filter(Boolean).join(" ");
  if (!header) {
    return segment.text;
  }
  return `${header}\n${segment.text}`;
}

function serializeNormalizedSegmentsForPrompt(segments) {
  return (segments || [])
    .map((segment) => {
      const header = [
        segment.index ? `#${segment.index}` : "",
        segment.speaker || "",
        segment.timestamp || "",
      ]
        .filter(Boolean)
        .join(" ");
      return header ? `${header}\n${segment.text}` : segment.text;
    })
    .join("\n\n");
}

function prefixDialogueWindowIds(dialogueWindows, prefix) {
  return (dialogueWindows || []).map((window) => ({
    ...window,
    window_id: `${prefix}_${window.window_id}`,
  }));
}

function buildChunkNormalizedTranscript(fullNormalized, chunkSegments, chunkId) {
  const speakerSlots = new Set(
    (chunkSegments || [])
      .map((segment) => normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker))
      .filter(Boolean),
  );
  const speakerRegistry = (fullNormalized?.speakerRegistry || []).filter((entry) =>
    speakerSlots.has(normalizeSpeakerLabel(entry?.speaker_slot || entry?.canonical_name)),
  );
  const dialogueWindows = prefixDialogueWindowIds(buildDialogueWindowsFromSegments(chunkSegments), chunkId);
  const plainText = chunkSegments.map(formatNormalizedSegment).join("\n\n");
  return {
    ...fullNormalized,
    mode: fullNormalized?.mode || "speaker_turns",
    plainText,
    segments: chunkSegments,
    speakerRegistry,
    dialogueWindows,
    stats: {
      raw_chars: fullNormalized?.stats?.raw_chars || plainText.length,
      normalized_chars: plainText.length,
      segment_count: chunkSegments.length,
      named_speaker_count: new Set(chunkSegments.map((item) => item.speaker).filter((item) => item && !isGenericSpeakerLabelValue(item))).size,
      timestamped_segment_count: chunkSegments.filter((item) => item.timestamp).length,
      dialogue_window_count: dialogueWindows.length,
    },
  };
}

function dedupeAdjacentWorkingNotesSections(sections) {
  const output = [];
  for (const section of sections || []) {
    const currentKey = normalizeSectionMatchKey(section?.heading || section?.gist);
    if (!output.length) {
      output.push(section);
      continue;
    }
    const last = output[output.length - 1];
    const lastKey = normalizeSectionMatchKey(last?.heading || last?.gist);
    if (currentKey && lastKey && currentKey === lastKey) {
      output[output.length - 1] = mergeWorkingNotesSectionPair(last, section);
      continue;
    }
    output.push(section);
  }
  return output;
}

function stabilizeWorkingNotesSectionsByOrder(sections, maxSections = LONG_MATERIAL_MAX_SECTIONS) {
  let nextSections = [...(sections || [])];
  while (nextSections.length > maxSections) {
    let mergeIndex = nextSections.length - 2;
    let bestScore = Infinity;
    for (let index = 0; index < nextSections.length - 1; index += 1) {
      const left = nextSections[index];
      const right = nextSections[index + 1];
      const score =
        (left?.claims?.length || 0) +
        (left?.evidence?.length || 0) +
        (left?.sparks?.length || 0) +
        (left?.dialogue_windows?.length || 0) +
        (right?.claims?.length || 0) +
        (right?.evidence?.length || 0) +
        (right?.sparks?.length || 0) +
        (right?.dialogue_windows?.length || 0);
      if (score < bestScore) {
        bestScore = score;
        mergeIndex = index;
      }
    }
    nextSections.splice(
      mergeIndex,
      2,
      mergeWorkingNotesSectionPair(nextSections[mergeIndex], nextSections[mergeIndex + 1]),
    );
  }
  return nextSections;
}

function mergeLongMaterialWorkingNotes(chunkNotes, fallbackTitle) {
  const summaries = dedupeCompactStringList(
    (chunkNotes || []).flatMap((notes) => notes?.summary || []),
    Math.max(LONG_MATERIAL_MIN_SECTIONS + 1, Math.min(LONG_MATERIAL_MAX_SECTIONS + 1, 12)),
    180,
  );
  const mergedSections = dedupeAdjacentWorkingNotesSections(
    (chunkNotes || []).flatMap((notes) => notes?.sections || []),
  );
  const stabilizedSections =
    mergedSections.length > LONG_MATERIAL_MAX_SECTIONS
      ? stabilizeWorkingNotesSectionsByOrder(mergedSections, LONG_MATERIAL_MAX_SECTIONS)
      : mergedSections;
  return {
    title: chooseArtifactTitle(chunkNotes?.[0]?.title, fallbackTitle, {
      summary: summaries,
      sections: stabilizedSections,
    }),
    summary: summaries,
    sections: stabilizedSections,
  };
}

function countDialogueSpeakerSwitches(turns) {
  let count = 0;
  let previous = "";
  for (const turn of turns || []) {
    const current = normalizeSpeakerLabel(turn?.speaker_slot || turn?.speaker);
    if (!current) {
      continue;
    }
    if (previous && previous !== current) {
      count += 1;
    }
    previous = current;
  }
  return count;
}

function countDialogueQuestionTurns(turns) {
  return (turns || []).reduce((count, turn) => {
    const text = cleanLine(turn?.text, 240);
    if (!text) {
      return count;
    }
    return /([?？]|为什么|怎么|那如果|真的吗|三句分别是什么|凭什么)/.test(text) ? count + 1 : count;
  }, 0);
}

function buildDialogueWindowText(cleanedTurns, maxLength = 720) {
  return cleanLine(
    (cleanedTurns || [])
      .map((turn) => {
        const speaker = cleanLine(turn?.speaker, 24);
        const text = cleanLine(turn?.text, 280);
        if (!speaker || !text) {
          return "";
        }
        return `${speaker}：${text}`;
      })
      .filter(Boolean)
      .join(" "),
    maxLength,
  );
}

function scoreDialogueWindowCandidate(cleanedTurns, segmentStartIndex = 0) {
  const distinctSpeakerCount = new Set(
    (cleanedTurns || [])
      .map((turn) => normalizeSpeakerLabel(turn?.speaker_slot || turn?.speaker))
      .filter(Boolean),
  ).size;
  if (distinctSpeakerCount < 2) {
    return -1;
  }

  const speakerSwitches = countDialogueSpeakerSwitches(cleanedTurns);
  if (speakerSwitches < 1) {
    return -1;
  }

  const text = buildDialogueWindowText(cleanedTurns, 720);
  if (!text || !startsWithSpeakerLabel(text)) {
    return -1;
  }

  const turnLengths = (cleanedTurns || []).map((turn) => cleanLine(turn?.text, 280).length);
  const maxTurnLength = turnLengths.length ? Math.max(...turnLengths) : 0;
  const longTurnCount = turnLengths.filter((length) => length > 180).length;
  const sentenceCount = (cleanedTurns || []).reduce(
    (count, turn) => count + String(turn?.text || "").split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean).length,
    0,
  );
  if (text.length > 480 || maxTurnLength > 200) {
    return -1;
  }
  if (speakerSwitches < 2 && (longTurnCount >= 1 || sentenceCount > 6)) {
    return -1;
  }

  let score = distinctSpeakerCount * 10 + speakerSwitches * 4 + countDialogueQuestionTurns(cleanedTurns) * 3;
  if (cleanedTurns.length >= 2 && cleanedTurns.length <= 4) {
    score += 4;
  }
  if (text.length >= 60 && text.length <= 420) {
    score += 5;
  } else if (text.length > 420) {
    score -= 8;
  } else if (text.length < 40) {
    score -= 6;
  }
  score -= longTurnCount * 3;
  if (sentenceCount > 6) {
    score -= 4;
  }
  if (segmentStartIndex <= 2 && /(欢迎收听|大家好|hello|hi|我是|这一期|今天我们)/i.test(text)) {
    score -= 10;
  }
  if (/^(哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸|呃|嗯)[，,\s]/u.test(text)) {
    score -= 3;
  }
  if (/(几点|mbti|录过吗|测一下|先休息|广告之后)/i.test(text)) {
    score -= 5;
  }
  return score;
}

function getDialogueWindowOverlapRatio(leftRange, rightRange) {
  const leftStart = Number(leftRange?.[0] || 0);
  const leftEnd = Number(leftRange?.[1] || 0);
  const rightStart = Number(rightRange?.[0] || 0);
  const rightEnd = Number(rightRange?.[1] || 0);
  if (!leftStart || !leftEnd || !rightStart || !rightEnd) {
    return 0;
  }
  const overlap = Math.max(0, Math.min(leftEnd, rightEnd) - Math.max(leftStart, rightStart) + 1);
  if (!overlap) {
    return 0;
  }
  const leftLength = Math.max(1, leftEnd - leftStart + 1);
  const rightLength = Math.max(1, rightEnd - rightStart + 1);
  return overlap / Math.min(leftLength, rightLength);
}

function buildDialogueWindowsFromSegments(segments, maxItems = 18) {
  if (!segments?.length) {
    return [];
  }

  const ranked = [];
  for (let start = 0; start < segments.length; start += 1) {
    for (let size = 2; size <= 4 && start + size <= segments.length; size += 1) {
      const windowSegments = segments.slice(start, start + size);
      const cleanedTurns = choosePreferredDialogueTurns(
        windowSegments
          .map((segment) => ({
            speaker_slot: cleanLine(segment?.speaker_slot, 40),
            speaker: cleanLine(segment?.speaker, 24),
            text: cleanLine(segment?.text, 280),
          }))
          .filter((turn) => turn.speaker && turn.text),
        4,
      );
      const score = scoreDialogueWindowCandidate(cleanedTurns, start);
      if (score < 12) {
        continue;
      }
      ranked.push({
        speaker_slots: [...new Set(cleanedTurns.map((turn) => turn.speaker_slot).filter(Boolean))],
        segment_range: [windowSegments[0]?.index || start + 1, windowSegments[windowSegments.length - 1]?.index || start + size],
        cleaned_turns: cleanedTurns,
        score,
        preview: buildDialogueWindowText(cleanedTurns, 180),
      });
    }
  }

  ranked.sort((left, right) => right.score - left.score || left.segment_range[0] - right.segment_range[0]);
  const selected = [];
  for (const candidate of ranked) {
    if (selected.some((kept) => getDialogueWindowOverlapRatio(candidate.segment_range, kept.segment_range) >= 0.75)) {
      continue;
    }
    selected.push(candidate);
    if (selected.length >= maxItems) {
      break;
    }
  }

  return selected
    .sort((left, right) => left.segment_range[0] - right.segment_range[0])
    .map((candidate, index) => ({
      window_id: `dw_${String(index + 1).padStart(2, "0")}`,
      speaker_slots: candidate.speaker_slots,
      segment_range: candidate.segment_range,
      cleaned_turns: candidate.cleaned_turns,
      preview: candidate.preview,
      score: candidate.score,
    }));
}

function buildDialogueWindowLookup(dialogueWindows = []) {
  const lookup = new Map();
  for (const window of dialogueWindows || []) {
    const windowId = cleanLine(window?.window_id, 24);
    if (windowId) {
      lookup.set(windowId, window);
    }
  }
  return lookup;
}

function serializeDialogueWindowCatalogForPrompt(dialogueWindows = []) {
  if (!dialogueWindows.length) {
    return "[]";
  }
  return JSON.stringify(
    dialogueWindows.map((window) => ({
      window_id: window.window_id,
      speaker_slots: window.speaker_slots,
      segment_range: window.segment_range,
      turns: window.cleaned_turns,
      preview: window.preview,
    })),
    null,
    2,
  );
}

export function normalizeTranscriptInput(transcriptText, sourceHints = "") {
  const normalizedHints = normalizeSourceHints(sourceHints);
  const speakerMap = buildSpeakerMapFromTranscript(transcriptText, normalizedHints);
  const turns = parseTranscriptTurns(transcriptText);

  if (turns.length) {
    const initialSegments = turns
      .map((turn, index) => {
        const normalizedLabel = normalizeSpeakerLabel(turn.label);
        const speaker = speakerMap.get(normalizedLabel) || cleanLine(turn.label, 40);
        const text = cleanParagraph(turn.text, 1_200);
        if (!text) {
          return null;
        }
        return {
          index: index + 1,
          ...(normalizedLabel ? { speaker_slot: normalizedLabel } : {}),
          ...(speaker ? { speaker } : {}),
          ...(turn.timestamp ? { timestamp: turn.timestamp } : {}),
          text,
        };
      })
      .filter(Boolean);
    const filteredMusic = filterMusicSegments(initialSegments);
    const speakerRegistry = buildSpeakerRegistry({
      segments: filteredMusic.segments,
      titleHint: normalizedHints.titleHint,
      shownotesText: normalizedHints.shownotesText,
      sourceText: transcriptText,
      speakerMap,
    });
    const suppressed = suppressResidualGenericSpeakerSlots(filteredMusic.segments, speakerRegistry);
    const registrySpeakerMap = buildSpeakerMapFromSpeakerRegistry(suppressed.speakerRegistry);
    const segments = suppressed.segments.map((segment) => ({
      ...segment,
      ...(segment.speaker ? { speaker: registrySpeakerMap.get(normalizeSpeakerLabel(segment.speaker)) || canonicalizeNamesInText(segment.speaker, registrySpeakerMap) } : {}),
      text: replaceInlineSpeakerLabels(segment.text, registrySpeakerMap),
    }));
    const dialogueWindows = buildDialogueWindowsFromSegments(segments);
    const plainText = segments.map(formatNormalizedSegment).join("\n\n");

    return {
      mode: "speaker_turns",
      plainText,
      segments,
      speakerRegistry: suppressed.speakerRegistry,
      dialogueWindows,
      stats: {
        raw_chars: String(transcriptText || "").length,
        normalized_chars: plainText.length,
        segment_count: segments.length,
        named_speaker_count: new Set(segments.map((item) => item.speaker).filter((item) => item && !isGenericSpeakerLabelValue(item))).size,
        timestamped_segment_count: segments.filter((item) => item.timestamp).length,
        dialogue_window_count: dialogueWindows.length,
        filtered_music_segments: filteredMusic.removed,
      },
    };
  }

  const paragraphs = splitTranscriptParagraphs(transcriptText);
  const filteredParagraphs = paragraphs.filter((text) => !isLikelyMusicCueText(text));
  const segments = filteredParagraphs.map((text, index) => ({ index: index + 1, text }));
  const plainText = filteredParagraphs.join("\n\n");

  return {
    mode: "paragraphs",
    plainText,
    segments,
    speakerRegistry: [],
    dialogueWindows: [],
    stats: {
      raw_chars: String(transcriptText || "").length,
      normalized_chars: plainText.length,
      segment_count: segments.length,
      named_speaker_count: 0,
      timestamped_segment_count: 0,
      dialogue_window_count: 0,
      filtered_music_segments: Math.max(0, paragraphs.length - filteredParagraphs.length),
    },
  };
}

function replaceInlineSpeakerLabels(text, speakerMap) {
  if (!text || !speakerMap?.size) {
    return text || "";
  }
  let output = String(text);
  for (const [label, name] of speakerMap.entries()) {
    let pattern = null;
    const speakerDigits = label.match(/^speaker(\d+)$/i);
    const narratorDigits = label.match(/^发言人(\d+)$/i);
    if (speakerDigits) {
      pattern = new RegExp(`speaker\\s*${speakerDigits[1]}`, "gi");
    } else if (narratorDigits) {
      pattern = new RegExp(`发言人\\s*${narratorDigits[1]}`, "g");
    }
    if (!pattern) {
      continue;
    }
    output = output.replace(pattern, name);
  }
  return output;
}

function applySpeakerMapToSpeakerTextEntries(entries, speakerMap) {
  return (entries || []).map((entry) => {
    if (typeof entry === "string") {
      return replaceInlineSpeakerLabels(entry, speakerMap);
    }
    const normalized = normalizeSpeakerLabel(entry.speaker);
    const speaker = speakerMap?.get(normalized) || entry.speaker;
    return {
      ...(speaker ? { speaker } : {}),
      text: replaceInlineSpeakerLabels(entry.text, speakerMap),
    };
  });
}

function applySpeakerMapToDialogueWindowRefs(entries, speakerMap) {
  return (entries || []).map((entry) => ({
    ...entry,
    why: replaceInlineSpeakerLabels(entry?.why, speakerMap),
    preview: replaceInlineSpeakerLabels(entry?.preview, speakerMap),
    turns: (entry?.turns || []).map((turn) => {
      const normalized = normalizeSpeakerLabel(turn?.speaker);
      const speaker = speakerMap?.get(normalized) || turn?.speaker;
      return {
        ...(turn?.speaker_slot ? { speaker_slot: turn.speaker_slot } : {}),
        ...(speaker ? { speaker } : {}),
        text: replaceInlineSpeakerLabels(turn?.text, speakerMap),
      };
    }),
  }));
}

function applySpeakerMapToWorkingNotes(workingNotes, speakerMap) {
  if (!workingNotes || !speakerMap?.size) {
    return workingNotes;
  }
  return {
    ...workingNotes,
    sections: workingNotes.sections.map((section) => ({
      ...section,
      evidence: applySpeakerMapToSpeakerTextEntries(section.evidence, speakerMap),
      dialogue_windows: applySpeakerMapToDialogueWindowRefs(section.dialogue_windows, speakerMap),
      dialogue: applySpeakerMapToSpeakerTextEntries(section.dialogue, speakerMap),
      sparks: applySpeakerMapToSpeakerTextEntries(section.sparks, speakerMap),
    })),
  };
}

function applySpeakerMapToDraft(bookletDraft, speakerMap) {
  if (!bookletDraft || !speakerMap?.size) {
    return bookletDraft;
  }
  return {
    ...bookletDraft,
    sections: bookletDraft.sections.map((section) => ({
      ...section,
      evidence: applySpeakerMapToSpeakerTextEntries(section.evidence, speakerMap),
      quotes: applySpeakerMapToSpeakerTextEntries(section.quotes, speakerMap),
      dialogue_windows: applySpeakerMapToDialogueWindowRefs(section.dialogue_windows, speakerMap),
      dialogue: applySpeakerMapToSpeakerTextEntries(section.dialogue, speakerMap),
      body: replaceInlineSpeakerLabels(section.body, speakerMap),
    })),
  };
}

function collectNameLikeCandidatesFromText(text) {
  const matches = String(text || "").match(/[A-Za-z][A-Za-z0-9_-]{1,15}|[\u4e00-\u9fa5·]{1,12}/g) || [];
  return dedupeSpeakerNames(matches);
}

function collectNameLikeCandidatesFromValue(value, output = []) {
  if (!value) {
    return output;
  }
  if (typeof value === "string") {
    output.push(...collectNameLikeCandidatesFromText(value));
    return output;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectNameLikeCandidatesFromValue(item, output);
    }
    return output;
  }
  if (typeof value === "object") {
    for (const item of Object.values(value)) {
      collectNameLikeCandidatesFromValue(item, output);
    }
  }
  return output;
}

function buildNameAliasMap({ sourceText = "", speakerRegistry = [], targetValue = null, expectedSpeakerCount = 0 } = {}) {
  const registrySpeakerMap = buildSpeakerMapFromSpeakerRegistry(speakerRegistry);
  const canonicalNames = dedupeSpeakerNames((speakerRegistry || []).map((entry) => cleanLine(entry?.canonical_name, 24)));
  const targetText = JSON.stringify(targetValue || {});
  const inferredCandidates = [];
  for (const canonical of canonicalNames) {
    if (!/^[\u4e00-\u9fa5·]{2,8}$/.test(canonical)) {
      continue;
    }
    const suffix = canonical.slice(1);
    if (!suffix) {
      continue;
    }
    const pattern = new RegExp(`[\\u4e00-\\u9fa5·]${escapeRegExp(suffix)}`, "g");
    inferredCandidates.push(...(targetText.match(pattern) || []));
  }
  const candidates = dedupeSpeakerNames([
    ...(speakerRegistry || []).flatMap((entry) => entry?.aliases || []),
    ...collectNameLikeCandidatesFromValue(targetValue),
    ...inferredCandidates,
  ]).filter((candidate) => !isClearlyNonNameAliasCandidate(candidate));
  const aliasMap = new Map();
  const trustedCanonicalNames = new Set(canonicalNames.map((name) => cleanLine(name, 24)));
  for (const entry of speakerRegistry || []) {
    const canonical = cleanLine(entry?.canonical_name, 24);
    for (const alias of entry?.aliases || []) {
      const cleanedAlias = cleanLine(alias, 24);
      if (cleanedAlias && canonical && cleanedAlias !== canonical && !isClearlyNonNameAliasCandidate(cleanedAlias)) {
        aliasMap.set(cleanedAlias, canonical);
      }
    }
  }
  const shortChineseNameCount = dedupeSpeakerNames([
    ...canonicalNames.filter(isShortChineseSpeakerName),
    ...candidates.filter(isShortChineseSpeakerName),
  ]).length;
  const needsAliasCollapse = expectedSpeakerCount > 0 && shortChineseNameCount > expectedSpeakerCount;

  for (const candidate of candidates) {
    if (isClearlyNonNameAliasCandidate(candidate)) {
      continue;
    }
    for (const canonical of canonicalNames) {
      if (!candidate || !canonical || candidate === canonical) {
        continue;
      }
      if (looksLikeSpeakerAliasVariant(candidate, canonical)) {
        const strongCandidateMentions = countStrongSpeakerNameMentions(sourceText, candidate);
        const targetSpeakerMentions = countSpeakerLikeNameMentions(targetText, candidate);
        const explicitAlias = (speakerRegistry || []).some((entry) => (entry?.aliases || []).includes(candidate));
        if (!explicitAlias && strongCandidateMentions === 0 && targetSpeakerMentions === 0) {
          continue;
        }
        const canonicalScore = scoreCanonicalSpeakerName(canonical, { titleHint: "", sourceText, targetText, speakerMap: registrySpeakerMap });
        const candidateScore = scoreCanonicalSpeakerName(candidate, { titleHint: "", sourceText, targetText, speakerMap: registrySpeakerMap });
        const canonicalIsTrusted = trustedCanonicalNames.has(cleanLine(canonical, 24));
        const candidateIsTrusted = trustedCanonicalNames.has(cleanLine(candidate, 24));
        if ((needsAliasCollapse || (canonicalIsTrusted && !candidateIsTrusted)) && canonicalScore >= candidateScore) {
          aliasMap.set(candidate, canonical);
        }
        continue;
      }
      if (candidate.length !== canonical.length || candidate.length < 2 || !needsAliasCollapse) {
        continue;
      }
      const sharedPrefix = candidate.slice(0, -1) === canonical.slice(0, -1);
      const sharedSuffix = candidate.slice(1) === canonical.slice(1);
      if (!sharedPrefix && !sharedSuffix) {
        continue;
      }
      const canonicalCount = countLiteralOccurrences(sourceText, canonical);
      const candidateCount = countLiteralOccurrences(sourceText, candidate);
      if (canonicalCount < 1 || canonicalCount <= candidateCount) {
        continue;
      }
      aliasMap.set(candidate, canonical);
    }
  }

  return flattenSpeakerAliasMap(aliasMap);
}

function flattenSpeakerAliasMap(aliasMap) {
  const output = new Map();
  for (const [alias, canonical] of aliasMap || []) {
    let resolved = canonical;
    const seen = new Set([alias]);
    while (aliasMap?.has(resolved) && !seen.has(resolved)) {
      seen.add(resolved);
      resolved = aliasMap.get(resolved);
    }
    output.set(alias, resolved);
  }
  return output;
}

function isContextSensitiveSpeakerAlias(alias, canonical) {
  const candidate = cleanLine(alias, 24);
  const target = cleanLine(canonical, 24);
  if (!candidate || !target || candidate === target) {
    return false;
  }
  return /^[\u4e00-\u9fa5·]$/u.test(candidate) || /^(东|南|西|北)方$/u.test(candidate);
}

function replaceContextualSpeakerAliasMentions(text, alias, canonical) {
  let output = String(text || "");
  if (!output || !alias || !canonical) {
    return output;
  }
  if (cleanLine(output, 24) === alias) {
    return canonical;
  }
  const escapedAlias = escapeRegExp(alias);
  const speakerVerbs = "(?:指出|提到|认为|观察到|分析|分享|解释|总结|坦言|强调|补充|回应|觉得|表示|直言|感叹|说|讲|聊|描述|批评)";
  output = output.replace(new RegExp(`(^|[\\s\\n\\r\\t"'“”‘’（(【\\[]+)${escapedAlias}(?=\\s*[：:])`, "gu"), `$1${canonical}`);
  output = output.replace(new RegExp(`(^|[\\s\\n\\r\\t"'“”‘’（(【\\[，,。！？!?；;、]|[和与及、/])${escapedAlias}(?=${speakerVerbs})`, "gu"), `$1${canonical}`);
  return output;
}

function canonicalizeNamesInText(text, aliasMap) {
  let output = String(text || "");
  const replacements = [...(aliasMap || [])].sort((left, right) => right[0].length - left[0].length);
  for (const [alias, canonical] of replacements) {
    output = isContextSensitiveSpeakerAlias(alias, canonical)
      ? replaceContextualSpeakerAliasMentions(output, alias, canonical)
      : replaceAllLiteral(output, alias, canonical);
  }
  return output;
}

function canonicalizeNamesInSpeakerTextEntries(entries, aliasMap) {
  return (entries || []).map((entry) => {
    if (typeof entry === "string") {
      return canonicalizeNamesInText(entry, aliasMap);
    }
    return {
      ...(entry?.speaker ? { speaker: canonicalizeNamesInText(entry.speaker, aliasMap) } : {}),
      text: canonicalizeNamesInText(entry?.text, aliasMap),
    };
  });
}

function canonicalizeDialogueWindowRefs(entries, aliasMap) {
  return (entries || []).map((entry) => ({
    ...entry,
    why: canonicalizeNamesInText(entry?.why, aliasMap),
    preview: canonicalizeNamesInText(entry?.preview, aliasMap),
    turns: canonicalizeNamesInSpeakerTextEntries(entry?.turns, aliasMap),
  }));
}

function stripGenericSpeakerPrefix(text) {
  return String(text || "").replace(/\b(?:speaker\s*\d+|发言人\s*\d+)[：:]\s*/gi, "");
}

function stripUnresolvedGenericSpeakerLabelsFromEntries(entries) {
  return (entries || []).map((entry) => {
    if (typeof entry === "string") {
      return stripGenericSpeakerPrefix(entry);
    }
    const speaker = isGenericSpeakerLabelValue(entry?.speaker) ? "" : cleanLine(entry?.speaker, 40);
    return {
      ...(speaker ? { speaker } : {}),
      text: stripGenericSpeakerPrefix(entry?.text),
    };
  });
}

function stripUnresolvedGenericSpeakerLabelsFromDraft(bookletDraft) {
  if (!bookletDraft?.sections?.length) {
    return bookletDraft;
  }
  return {
    ...bookletDraft,
    sections: bookletDraft.sections.map((section) => ({
      ...section,
      intro: stripGenericSpeakerPrefix(section.intro),
      conceptNote: stripGenericSpeakerPrefix(section.conceptNote),
      claims: (section.claims || []).map((item) => stripGenericSpeakerPrefix(item)),
      why: (section.why || []).map((item) => stripGenericSpeakerPrefix(item)),
      butAlso: (section.butAlso || []).map((item) => stripGenericSpeakerPrefix(item)),
      evidence: stripUnresolvedGenericSpeakerLabelsFromEntries(section.evidence),
      quotes: stripUnresolvedGenericSpeakerLabelsFromEntries(section.quotes),
      dialogue_windows: (section.dialogue_windows || []).map((entry) => ({
        ...entry,
        preview: stripGenericSpeakerPrefix(entry?.preview),
        turns: stripUnresolvedGenericSpeakerLabelsFromEntries(entry?.turns),
      })),
      dialogue: stripUnresolvedGenericSpeakerLabelsFromEntries(section.dialogue),
      body: stripGenericSpeakerPrefix(section.body),
    })),
  };
}

function canonicalizeWorkingNotesNames(workingNotes, aliasMap) {
  if (!workingNotes || !aliasMap?.size) {
    return workingNotes;
  }
  return {
    ...workingNotes,
    title: canonicalizeNamesInText(workingNotes.title, aliasMap),
    summary: (workingNotes.summary || []).map((item) => canonicalizeNamesInText(item, aliasMap)),
    sections: (workingNotes.sections || []).map((section) => ({
      ...section,
      heading: canonicalizeNamesInText(section.heading, aliasMap),
      gist: canonicalizeNamesInText(section.gist, aliasMap),
      claims: (section.claims || []).map((item) => canonicalizeNamesInText(item, aliasMap)),
      evidence: canonicalizeNamesInSpeakerTextEntries(section.evidence, aliasMap),
      dialogue_windows: canonicalizeDialogueWindowRefs(section.dialogue_windows, aliasMap),
      dialogue: canonicalizeNamesInSpeakerTextEntries(section.dialogue, aliasMap),
      sparks: canonicalizeNamesInSpeakerTextEntries(section.sparks, aliasMap),
    })),
  };
}

function canonicalizeBookletDraftNames(bookletDraft, aliasMap) {
  if (!bookletDraft || !aliasMap?.size) {
    return bookletDraft;
  }
  return {
    ...bookletDraft,
    title: canonicalizeNamesInText(bookletDraft.title, aliasMap),
    sections: (bookletDraft.sections || []).map((section) => ({
      ...section,
      heading: canonicalizeNamesInText(section.heading, aliasMap),
      intro: canonicalizeNamesInText(section.intro, aliasMap),
      conceptNote: canonicalizeNamesInText(section.conceptNote, aliasMap),
      claims: (section.claims || []).map((item) => canonicalizeNamesInText(item, aliasMap)),
      why: (section.why || []).map((item) => canonicalizeNamesInText(item, aliasMap)),
      butAlso: (section.butAlso || []).map((item) => canonicalizeNamesInText(item, aliasMap)),
      evidence: canonicalizeNamesInSpeakerTextEntries(section.evidence, aliasMap),
      quotes: canonicalizeNamesInSpeakerTextEntries(section.quotes, aliasMap),
      dialogue_windows: canonicalizeDialogueWindowRefs(section.dialogue_windows, aliasMap),
      dialogue: canonicalizeNamesInSpeakerTextEntries(section.dialogue, aliasMap),
      body: canonicalizeNamesInText(section.body, aliasMap),
    })),
  };
}

function readStringList(input, maxItems, maxItemLength) {
  if (!Array.isArray(input)) {
    return [];
  }
  const seen = new Set();
  const output = [];
  for (const item of input) {
    const cleaned = cleanLine(item, maxItemLength);
    if (!cleaned || seen.has(cleaned)) {
      continue;
    }
    seen.add(cleaned);
    output.push(cleaned);
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function readSpeakerTextEntry(input, maxTextLength) {
  if (!input) {
    return null;
  }
  if (typeof input === "string") {
    const cleaned = cleanLine(input, maxTextLength + 42);
    if (!cleaned) {
      return null;
    }
    const match = cleaned.match(/^([^：:\n]{1,24})[：:]\s*(.+)$/);
    if (!match) {
      return { text: cleanLine(cleaned, maxTextLength) };
    }
    const speaker = cleanLine(match[1], 40);
    const text = cleanLine(match[2], maxTextLength);
    if (!text) {
      return null;
    }
    return speaker ? { speaker, text } : { text };
  }
  if (typeof input !== "object") {
    return null;
  }
  const speaker = cleanLine(input.speaker, 40);
  const text = cleanLine(input.text, maxTextLength);
  if (!text) {
    return null;
  }
  return speaker ? { speaker, text } : { text };
}

function readSpeakerTextList(input, maxItems, maxTextLength) {
  if (!Array.isArray(input)) {
    return [];
  }
  const seen = new Set();
  const output = [];
  for (const item of input) {
    const entry = readSpeakerTextEntry(item, maxTextLength);
    if (!entry) {
      continue;
    }
    const key = `${entry.speaker || ""}::${entry.text}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    output.push(entry);
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function normalizeDialogueWindowId(input) {
  const candidate = cleanLine(input, 24).toLowerCase();
  return /^dw_\d{2,}$/i.test(candidate) ? candidate : "";
}

function readDialogueWindowSelectionList(input, maxItems = 3) {
  if (!Array.isArray(input)) {
    return [];
  }
  const output = [];
  const seen = new Set();
  for (const item of input) {
    const windowId =
      typeof item === "string"
        ? normalizeDialogueWindowId(item)
        : normalizeDialogueWindowId(item?.window_id || item?.windowId);
    if (!windowId || seen.has(windowId)) {
      continue;
    }
    seen.add(windowId);
    output.push({
      window_id: windowId,
      why: cleanLine(typeof item === "object" ? item?.why || item?.anchor_hint : "", 180),
      speaker_slots: Array.isArray(item?.speaker_slots)
        ? item.speaker_slots.map((value) => cleanLine(value, 40)).filter(Boolean).slice(0, 4)
        : [],
      segment_range: Array.isArray(item?.segment_range)
        ? item.segment_range.slice(0, 2).map((value) => Number(value) || 0)
        : [],
      turns: readSpeakerTextList(item?.turns || item?.cleaned_turns, 4, 280),
      preview: cleanLine(item?.preview, 180),
    });
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function materializeDialogueWindowRefs(refs, dialogueWindowLookup, maxItems = 3) {
  const output = [];
  const seen = new Set();
  for (const ref of refs || []) {
    const windowId = normalizeDialogueWindowId(ref?.window_id);
    if (!windowId || seen.has(windowId)) {
      continue;
    }
    const window = dialogueWindowLookup?.get(windowId);
    const turns = choosePreferredDialogueTurns(
      window
        ? (window.cleaned_turns || []).map((turn) => ({
            ...(turn?.speaker_slot ? { speaker_slot: turn.speaker_slot } : {}),
            ...(turn?.speaker ? { speaker: turn.speaker } : {}),
            text: cleanLine(turn?.text, 280),
          }))
        : readSpeakerTextList(ref?.turns || ref?.cleaned_turns, 4, 280),
      4,
    );
    if (!turns.length || !hasMultiSpeakerDialogueTurns(turns)) {
      continue;
    }
    seen.add(windowId);
    output.push({
      window_id: windowId,
      why: cleanLine(ref?.why, 180),
      speaker_slots: window
        ? [...(window.speaker_slots || [])]
        : (ref?.speaker_slots || []).map((value) => cleanLine(value, 40)).filter(Boolean).slice(0, 4),
      segment_range: window
        ? [...(window.segment_range || [])]
        : (ref?.segment_range || []).slice(0, 2).map((value) => Number(value) || 0),
      turns,
      preview: cleanLine(window?.preview || ref?.preview || buildDialogueWindowText(turns, 180), 180),
    });
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function materializeDialogueEntriesFromWindowRefs(refs, maxItems = 3) {
  const output = [];
  for (const ref of refs || []) {
    const turns = choosePreferredDialogueTurns(ref?.turns || [], 4);
    if (!hasMultiSpeakerDialogueTurns(turns)) {
      continue;
    }
    const text = buildDialogueWindowText(turns, 480);
    if (!text || !startsWithSpeakerLabel(text)) {
      continue;
    }
    output.push({
      text,
      source_window_id: ref.window_id,
    });
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function matchDialogueEntriesToWindowRefs(entries, dialogueWindows, maxItems = 3) {
  if (!entries?.length || !dialogueWindows?.length) {
    return [];
  }
  const ranked = [];
  for (const entry of entries || []) {
    let best = null;
    for (const window of dialogueWindows || []) {
      const score = scoreDialogueEntryAgainstWindow(entry, window.cleaned_turns || []);
      if (!best || score > best.score) {
        best = { window, score };
      }
    }
    if (best && best.score >= 7) {
      ranked.push(best);
    }
  }
  ranked.sort((left, right) => right.score - left.score || left.window.segment_range[0] - right.window.segment_range[0]);
  const selected = [];
  const seen = new Set();
  for (const item of ranked) {
    if (seen.has(item.window.window_id)) {
      continue;
    }
    seen.add(item.window.window_id);
    selected.push({ window_id: item.window.window_id, why: "" });
    if (selected.length >= maxItems) {
      break;
    }
  }
  return selected;
}

function countInlineSpeakerMentions(text) {
  const matches = String(text || "").match(new RegExp(`${SPEAKER_LABEL_PATTERN}[：:]`, "g"));
  return matches ? matches.length : 0;
}

function formatSpeakerTextEntry(entry) {
  if (!entry?.text) {
    return "";
  }
  return entry.speaker ? `${entry.speaker}：${entry.text}` : entry.text;
}

function stripLeadingDialogueFiller(text) {
  let candidate = cleanLine(text, 280);
  for (let index = 0; index < 4; index += 1) {
    const next = candidate
      .replace(
        /^(?:(?:对对对+|是是是+|嗯嗯嗯+|啊啊啊+|哦哦哦+|对|是|是的|对的|对啊|对呀|是啊|是呀|嗯|啊|哦|好|好的|没错|确实|ok|okay|yes|yeah)(?:[，,、。\s]|$))+?/iu,
        "",
      )
      .trim();
    if (!next || next === candidate) {
      break;
    }
    candidate = next;
  }
  return candidate;
}

function cleanDialogueTurnText(text, maxLength = 280) {
  const candidate = cleanLine(text, maxLength)
    .replace(/^(?:哈哈哈+|哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸|呃|嗯|啊|哦|唉)[，,。\s]*/u, "")
    .replace(/^(?:欢迎收听|大家好|hello|hi|我是|这一期|今天我们|我们聊|广告之后)[^。！？!?]{0,80}(?:[。！？!?]|$)/iu, "")
    .replace(/\s+/g, " ")
    .trim();
  return cleanLine(stripLeadingDialogueFiller(candidate), maxLength);
}

function isLikelyNoisyDialogueLeadTurn(turn) {
  const rawText = cleanLine(turn?.text, 280);
  const cleanedText = cleanDialogueTurnText(rawText, 280);
  if (!rawText || !cleanedText) {
    return true;
  }
  if (/^(欢迎收听|大家好|hello|hi|我是|这一期|今天我们|我们聊)/iu.test(rawText)) {
    return true;
  }
  if (/^(?:哈哈哈+|哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸|呃|嗯|啊|哦|唉)[，,。\s]*/u.test(rawText) && cleanedText.length <= 48) {
    return true;
  }
  return false;
}

function sanitizeDialogueTurns(turns, { dropGenericSpeakers = false, maxItems = 4 } = {}) {
  let sanitized = (turns || [])
    .map((turn) => {
      const speaker = cleanLine(turn?.speaker, 24);
      const speaker_slot = cleanLine(turn?.speaker_slot, 40);
      const text = cleanDialogueTurnText(turn?.text, 280);
      if (!text) {
        return null;
      }
      if (dropGenericSpeakers && isGenericSpeakerLabelValue(speaker || speaker_slot)) {
        return null;
      }
      return {
        ...(speaker_slot ? { speaker_slot } : {}),
        ...(speaker ? { speaker } : {}),
        text,
      };
    })
    .filter(Boolean);

  while (sanitized.length >= 3 && isLikelyNoisyDialogueLeadTurn(sanitized[0])) {
    sanitized = sanitized.slice(1);
  }

  return sanitized.slice(0, maxItems);
}

function choosePreferredDialogueTurns(turns, maxItems = 4) {
  const namedOnly = sanitizeDialogueTurns(turns, { dropGenericSpeakers: true, maxItems });
  const distinctNamedSpeakers = new Set(namedOnly.map((turn) => normalizeSpeakerLabel(turn.speaker || turn.speaker_slot)).filter(Boolean));
  if (namedOnly.length >= 2 && distinctNamedSpeakers.size >= 2) {
    return namedOnly;
  }
  return sanitizeDialogueTurns(turns, { dropGenericSpeakers: false, maxItems });
}

function hasMultiSpeakerDialogueTurns(turns) {
  const candidateTurns = sanitizeDialogueTurns(turns, { dropGenericSpeakers: false, maxItems: 4 });
  if (candidateTurns.length < 2) {
    return false;
  }
  const distinctSpeakers = new Set(
    candidateTurns
      .map((turn) => normalizeSpeakerLabel(turn.speaker || turn.speaker_slot))
      .filter(Boolean),
  );
  return distinctSpeakers.size >= 2;
}

function trimDialogueLeadIn(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return "";
  }
  const matches = [...raw.matchAll(new RegExp(`(${SPEAKER_LABEL_PATTERN})[：:]`, "g"))];
  if (matches.length < 2 || matches[0]?.index == null || matches[0].index <= 0) {
    return raw;
  }
  const leadIn = raw.slice(0, matches[0].index).trim();
  if (leadIn.length > 32) {
    return raw;
  }
  return raw.slice(matches[0].index).trim();
}

function startsWithSpeakerLabel(text) {
  return new RegExp(`^(${SPEAKER_LABEL_PATTERN})[：:]\\s*\\S`).test(String(text || "").trim());
}

function formatSegmentAsSpeakerText(segment) {
  if (!segment?.text) {
    return "";
  }
  return segment.speaker ? `${segment.speaker}：${segment.text}` : segment.text;
}

function extractDistinctSpeakerNamesFromEntry(entry) {
  if (!entry?.text) {
    return [];
  }
  const speakers = new Set();
  const ownSpeaker = cleanLine(entry.speaker, 24);
  if (ownSpeaker) {
    speakers.add(ownSpeaker);
  }
  for (const speaker of extractInlineSpeakerNames(entry.text)) {
    const cleaned = cleanLine(speaker, 24);
    if (cleaned) {
      speakers.add(cleaned);
    }
  }
  return [...speakers];
}

function looksLikeExchangeBlock(entry) {
  if (!entry?.text) {
    return false;
  }
  return extractDistinctSpeakerNamesFromEntry(entry).length >= 2;
}

function normalizeDialogueEntries(entries, maxItems = 3) {
  if (!entries?.length) {
    return [];
  }
  const normalized = [];

  for (let index = 0; index < entries.length; index += 1) {
    const current = entries[index];
    if (!current?.text) {
      continue;
    }

    if (looksLikeExchangeBlock(current)) {
      const text = current.speaker && !current.text.startsWith(`${current.speaker}：`) && !current.text.startsWith(`${current.speaker}:`)
        ? `${current.speaker}：${current.text}`
        : current.text;
      const cleanedBlock = cleanLine(trimDialogueLeadIn(text), 480);
      if (startsWithSpeakerLabel(cleanedBlock)) {
        normalized.push({ text: cleanedBlock });
      }
      continue;
    }

    const next = entries[index + 1];
    const nextSpeaker = normalizeSpeakerLabel(next?.speaker);
    const currentSpeaker = normalizeSpeakerLabel(current.speaker);
    const canMergePair =
      next?.text &&
      currentSpeaker &&
      nextSpeaker &&
      currentSpeaker !== nextSpeaker &&
      !looksLikeExchangeBlock(next);

    if (canMergePair) {
      const merged = `${formatSpeakerTextEntry(current)} ${formatSpeakerTextEntry(next)}`;
      const third = entries[index + 2];
      const thirdSpeaker = normalizeSpeakerLabel(third?.speaker);
      const canMergeThird =
        third?.text &&
        thirdSpeaker &&
        thirdSpeaker !== currentSpeaker &&
        thirdSpeaker !== nextSpeaker &&
        !looksLikeExchangeBlock(third);
      const mergedText = canMergeThird ? `${merged} ${formatSpeakerTextEntry(third)}` : merged;
      const cleanedMergedText = cleanLine(trimDialogueLeadIn(mergedText), 720);
      if (startsWithSpeakerLabel(cleanedMergedText)) {
        normalized.push({ text: cleanedMergedText });
      }
      index += canMergeThird ? 2 : 1;
      continue;
    }

    const cleanedText = trimDialogueLeadIn(current.text);
    if (current.speaker) {
      normalized.push({ speaker: current.speaker, text: cleanedText });
      continue;
    }
    if (startsWithSpeakerLabel(cleanedText)) {
      normalized.push({ text: cleanedText });
    }
  }

  return filterDialogueEntries(normalized, maxItems);
}

function extractInlineSpeakerNames(text) {
  const matches = [...String(text || "").matchAll(new RegExp(`(${SPEAKER_LABEL_PATTERN})[：:]`, "g"))];
  const unique = [];
  const seen = new Set();
  for (const match of matches) {
    const speaker = cleanLine(match[1], 24);
    if (!speaker || seen.has(speaker)) {
      continue;
    }
    seen.add(speaker);
    unique.push(speaker);
  }
  return unique;
}

function splitDialogueEntryIntoTurns(entry) {
  const text = formatSpeakerTextEntry(entry);
  if (!text) {
    return [];
  }
  const matches = [...String(text).matchAll(new RegExp(`(${SPEAKER_LABEL_PATTERN})[：:]\\s*`, "g"))];
  if (!matches.length) {
    return entry?.speaker ? [{ speaker: cleanLine(entry.speaker, 24), text: cleanLine(entry.text, 720) }] : [];
  }
  const turns = [];
  for (let index = 0; index < matches.length; index += 1) {
    const current = matches[index];
    const next = matches[index + 1];
    const speaker = cleanLine(current[1], 24);
    const start = current.index + current[0].length;
    const end = next ? next.index : text.length;
    const turnText = cleanLine(text.slice(start, end), 720);
    if (!speaker || !turnText) {
      continue;
    }
    turns.push({ speaker, text: turnText });
  }
  return turns;
}

function composeDialogueTurns(turns) {
  const chunks = [];
  for (const turn of turns || []) {
    const speaker = cleanLine(turn?.speaker, 24);
    const text = cleanLine(turn?.text, 720);
    if (!speaker || !text) {
      continue;
    }
    chunks.push(`${speaker}：${text}`);
  }
  const merged = cleanLine(chunks.join(" "), 720);
  return merged ? { text: merged } : null;
}

function extractSectionKeywords(section) {
  const keywordCounts = new Map();
  const stopwords = new Set([
    "我们", "你们", "他们", "自己", "一个", "一种", "这个", "那个", "这些", "那些", "这样", "那样",
    "因为", "所以", "就是", "其实", "然后", "开始", "进行", "讨论", "分享", "分析", "探讨", "揭示",
    "部分", "一节", "这节", "内容", "价值", "问题", "东西", "时候", "东西", "事情", "感觉", "现在",
    "女性", "文化", "生活", "情绪", "故事", "话题", "一种", "如何", "什么", "为什么",
    "about", "with", "that", "this", "from", "into", "they", "them", "more", "less"
  ]);
  const sourceTexts = [
    cleanLine(section?.heading, 120),
    cleanLine(section?.gist, 240),
    ...(section?.claims || []).map((item) => cleanLine(item, 180)),
    ...(section?.evidence || []).map((item) => cleanLine(formatSpeakerTextEntry(item), 240)),
    ...(section?.sparks || []).map((item) => cleanLine(formatSpeakerTextEntry(item), 240)),
  ].filter(Boolean);
  for (const source of sourceTexts) {
    const matches = source.match(/[A-Za-z][A-Za-z0-9.-]{2,}|[\u4e00-\u9fa5]{2,8}/g) || [];
    for (const match of matches) {
      const token = cleanLine(match, 24).toLowerCase();
      if (!token || stopwords.has(token) || /^\d+$/.test(token)) {
        continue;
      }
      keywordCounts.set(token, (keywordCounts.get(token) || 0) + 1);
    }
  }
  return [...keywordCounts.entries()]
    .sort((left, right) => right[1] - left[1] || right[0].length - left[0].length)
    .map(([token]) => token)
    .slice(0, 18);
}

function scoreDialogueWindowAgainstSection(turns, section, keywords) {
  const text = turns.map((turn) => `${turn.speaker}：${turn.text}`).join(" ");
  const distinctSpeakerCount = new Set(turns.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean)).size;
  if (distinctSpeakerCount < 2) {
    return { score: -1, keywordHits: 0 };
  }
  let score = 0;
  let keywordHits = 0;
  for (const keyword of keywords || []) {
    if (text.toLowerCase().includes(keyword)) {
      keywordHits += 1;
      score += Math.min(4, keyword.length >= 4 ? 3 : 2);
    }
  }
  const contextText = [
    cleanLine(section?.heading, 120),
    cleanLine(section?.gist, 240),
    ...(section?.claims || []),
    ...(section?.evidence || []).map((item) => formatSpeakerTextEntry(item)),
    ...(section?.sparks || []).map((item) => formatSpeakerTextEntry(item)),
  ].filter(Boolean).join(" ");
  score += computeTokenOverlapScore(text, contextText) * 20;
  if (/(欢迎收听|大家好|我是|这一期|我们聊|hello)/i.test(text)) {
    score -= 6;
  }
  if (turns.length >= 2 && turns.length <= 4) {
    score += 3;
  }
  return { score, keywordHits };
}

function trimDialogueEntryToSectionContext(entry, section) {
  const turns = splitDialogueEntryIntoTurns(entry);
  if (turns.length <= 2) {
    return entry;
  }
  const interactionRich = isInteractionRichDialogueTurns(turns);
  if (interactionRich && turns.length <= 4) {
    return entry;
  }
  const keywords = extractSectionKeywords(section);
  if (!keywords.length) {
    return entry;
  }

  let best = null;
  for (let start = 0; start < turns.length; start += 1) {
    for (let size = interactionRich ? 3 : 2; size <= 5 && start + size <= turns.length; size += 1) {
      const windowTurns = turns.slice(start, start + size);
      if (interactionRich && !preservesDialogueExchange(windowTurns)) {
        continue;
      }
      const result = scoreDialogueWindowAgainstSection(windowTurns, section, keywords);
      if (!best || result.score > best.score) {
        best = { turns: windowTurns, score: result.score, keywordHits: result.keywordHits };
      }
    }
  }

  const original = scoreDialogueWindowAgainstSection(turns, section, keywords);
  if (!best || best.score <= 0 || best.keywordHits === 0 || best.score < original.score + 2) {
    return entry;
  }
  const trimmed = composeDialogueTurns(best.turns);
  return trimmed || entry;
}

function isInteractionRichDialogueTurns(turns) {
  const distinctSpeakers = new Set((turns || []).map((turn) => normalizeSpeakerLabel(turn?.speaker)).filter(Boolean)).size;
  if (distinctSpeakers < 2 || (turns || []).length < 3) {
    return false;
  }
  return countDialogueSpeakerSwitches(turns) >= 2;
}

function preservesDialogueExchange(turns) {
  if (!isInteractionRichDialogueTurns(turns)) {
    return false;
  }
  const texts = (turns || []).map((turn) => cleanLine(turn?.text, 280)).filter(Boolean);
  if (!texts.length) {
    return false;
  }
  const questionIndex = texts.findIndex((text) => /[?？]|为什么|怎么|那如果|所以核心|三句分别是什么/.test(text));
  return questionIndex === -1 || questionIndex < texts.length - 1;
}

function isHighlyOverlappingDialogueEntries(left, right) {
  const leftText = formatSpeakerTextEntry(left);
  const rightText = formatSpeakerTextEntry(right);
  const leftCanonical = canonicalizeEntryText(leftText);
  const rightCanonical = canonicalizeEntryText(rightText);
  if (!leftCanonical || !rightCanonical) {
    return false;
  }
  if (leftCanonical.includes(rightCanonical) || rightCanonical.includes(leftCanonical)) {
    return true;
  }
  return computeTokenOverlapScore(leftText, rightText) >= 0.75;
}

function scoreDialogueEntryForSection(entry, section) {
  const turns = splitDialogueEntryIntoTurns(entry);
  const keywords = extractSectionKeywords(section);
  if (!turns.length || !keywords.length) {
    return 0;
  }
  return scoreDialogueWindowAgainstSection(turns, section, keywords).score;
}

function buildDialogueEntryFromSegments(windowSegments) {
  const text = cleanLine((windowSegments || []).map((segment) => formatSegmentAsSpeakerText(segment)).join(" "), 720);
  return text ? { text } : null;
}

function scoreTranscriptDialogueWindowForSection(windowSegments, section) {
  const entry = buildDialogueEntryFromSegments(windowSegments);
  if (!entry?.text) {
    return -1;
  }
  const distinctSpeakerCount = new Set(windowSegments.map((segment) => normalizeSpeakerLabel(segment.speaker)).filter(Boolean)).size;
  if (distinctSpeakerCount < 2) {
    return -1;
  }
  const fullText = entry.text;
  let score = scoreDialogueEntryForSection(entry, section);
  if (/(欢迎收听|大家好|hello|我是)/i.test(fullText)) {
    score -= 8;
  }
  if (/([?？]|为什么|怎么|那如果|所以核心|三句分别是什么)/.test(fullText)) {
    score += 4;
  }
  if (fullText.length < 60) {
    score -= 4;
  }
  return score;
}

function mineTranscriptDialogueForSection(section, normalizedTranscript, maxItems = 1) {
  const segments = normalizedTranscript?.segments || [];
  if (!segments.length) {
    return [];
  }

  const ranked = [];
  for (let start = 0; start < segments.length; start += 1) {
    for (let size = 2; size <= 4 && start + size <= segments.length; size += 1) {
      const windowSegments = segments.slice(start, start + size);
      const entry = buildDialogueEntryFromSegments(windowSegments);
      if (!entry?.text) {
        continue;
      }
      const score = scoreTranscriptDialogueWindowForSection(windowSegments, section);
      if (score < 10) {
        continue;
      }
      ranked.push({ entry, score });
    }
  }

  ranked.sort((left, right) => right.score - left.score);
  const selected = [];
  for (const item of ranked) {
    if (selected.some((kept) => isHighlyOverlappingDialogueEntries(item.entry, kept))) {
      continue;
    }
    selected.push(item.entry);
    if (selected.length >= maxItems) {
      break;
    }
  }
  return selected;
}

function countDistinctSpeakersAcrossDialogueWindows(dialogueWindows = []) {
  return new Set(
    (dialogueWindows || [])
      .flatMap((window) => (window?.turns || []).map((turn) => normalizeSpeakerLabel(turn?.speaker_slot || turn?.speaker)))
      .filter(Boolean),
  ).size;
}

function resolveDraftDialogueRetentionLimit(dialogueWindows = []) {
  if ((dialogueWindows || []).length < 2) {
    return 1;
  }
  return countDistinctSpeakersAcrossDialogueWindows(dialogueWindows) >= 3 ? 2 : 1;
}

function chooseSectionDialogueEntries(section, noteDialogue, draftDialogue, normalizedTranscript, maxItems = 1) {
  const sourceGroundedCandidates = [
    ...(noteDialogue || []),
    ...(draftDialogue || []),
  ];

  const ranked = sourceGroundedCandidates
    .map((entry) => ({ entry, score: scoreDialogueEntryForSection(entry, section) }))
    .filter((item) => item.score >= ((noteDialogue || []).length ? 8 : 4))
    .sort((left, right) => right.score - left.score);

  const selected = [];
  const selectedWindowIds = new Set();
  for (const item of ranked) {
    if (selected.some((kept) => isHighlyOverlappingDialogueEntries(item.entry, kept))) {
      continue;
    }
    selected.push(item.entry);
    if (item.entry?.source_window_id) {
      selectedWindowIds.add(item.entry.source_window_id);
    }
    if (selected.length >= maxItems) {
      break;
    }
  }

  if (selected.length < maxItems && maxItems > 1) {
    for (const item of ranked) {
      const windowId = cleanLine(item.entry?.source_window_id, 80);
      if (!windowId || selectedWindowIds.has(windowId)) {
        continue;
      }
      selected.push(item.entry);
      selectedWindowIds.add(windowId);
      if (selected.length >= maxItems) {
        break;
      }
    }
  }

  if (selected.length) {
    if (maxItems > 1 && selectedWindowIds.size > 1) {
      return selected.slice(0, maxItems);
    }
    return normalizeDialogueEntries(selected, maxItems);
  }

  return normalizeDialogueEntries(draftDialogue || [], maxItems);
}

function filterDialogueEntries(entries, maxItems = 3) {
  if (!entries?.length) {
    return [];
  }
  const rankDialogueEntry = (entry) => {
    const text = formatSpeakerTextEntry(entry);
    const distinctSpeakers = extractDistinctSpeakerNamesFromEntry(entry).length;
    const speakerMentions = countInlineSpeakerMentions(text) + (entry?.speaker ? 1 : 0);
    const length = cleanLine(text, 900).length;
    const sentenceCount = text.split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean).length;
    let score = distinctSpeakers * 10 + Math.min(speakerMentions, 8) * 2;
    if (length >= 80 && length <= 680) {
      score += 6;
    } else if (length > 680) {
      score += 3;
    } else if (length < 40) {
      score -= 4;
    }
    if (sentenceCount >= 2) {
      score += 2;
    }
    return score;
  };

  const ranked = entries
    .map((entry, index) => ({ entry, index, score: rankDialogueEntry(entry) }))
    .filter((item) => extractDistinctSpeakerNamesFromEntry(item.entry).length >= 2)
    .sort((left, right) => right.score - left.score || left.index - right.index);

  const selected = [];
  for (const item of ranked) {
    if (selected.some((kept) => isHighlyOverlappingDialogueEntries(item.entry, kept.entry))) {
      continue;
    }
    selected.push(item);
    if (selected.length >= maxItems) {
      break;
    }
  }

  return selected
    .sort((left, right) => left.index - right.index)
    .map((item) => item.entry);
}

function dedupeDialogueAcrossSections(sections) {
  const nextSections = (sections || []).map((section) => ({
    ...section,
    dialogue: Array.isArray(section.dialogue) ? [...section.dialogue] : section.dialogue,
  }));
  const kept = [];

  for (let sectionIndex = 0; sectionIndex < nextSections.length; sectionIndex += 1) {
    const section = nextSections[sectionIndex];
    if (!section?.dialogue?.length) {
      continue;
    }
    const filteredDialogue = [];
    for (const entry of section.dialogue) {
      const currentScore = scoreDialogueEntryForSection(entry, section);
      const overlapIndex = kept.findIndex((item) => isHighlyOverlappingDialogueEntries(entry, item.entry));
      if (overlapIndex === -1) {
        kept.push({ sectionIndex, entry, score: currentScore });
        filteredDialogue.push(entry);
        continue;
      }
      if (currentScore > kept[overlapIndex].score + 1) {
        const previous = kept[overlapIndex];
        nextSections[previous.sectionIndex].dialogue = (nextSections[previous.sectionIndex].dialogue || []).filter(
          (candidate) => `${candidate.speaker || ""}::${candidate.text}` !== `${previous.entry.speaker || ""}::${previous.entry.text}`,
        );
        kept[overlapIndex] = { sectionIndex, entry, score: currentScore };
        filteredDialogue.push(entry);
      }
    }
    nextSections[sectionIndex].dialogue = filteredDialogue;
  }

  return nextSections;
}

function canonicalizeEntryText(input) {
  return String(input || "")
    .replace(/[A-Za-z\u4e00-\u9fa5·]{1,24}[：:]/g, " ")
    .replace(/[“”"'`（）()【】\[\]….,，。！？!?:：；;\-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function tokenizeCanonicalText(input) {
  return canonicalizeEntryText(input)
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2);
}

function computeTokenOverlapScore(left, right) {
  const leftTokens = new Set(tokenizeCanonicalText(left));
  const rightTokens = new Set(tokenizeCanonicalText(right));
  if (!leftTokens.size || !rightTokens.size) {
    return 0;
  }
  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) {
      overlap += 1;
    }
  }
  const denominator = Math.max(1, Math.min(leftTokens.size, rightTokens.size));
  return overlap / denominator;
}

function scoreSingleEntryAgainstSegment(entry, segment) {
  const entryText = formatSpeakerTextEntry(entry);
  const segmentText = formatSegmentAsSpeakerText(segment);
  const canonicalEntry = canonicalizeEntryText(entryText);
  const canonicalSegment = canonicalizeEntryText(segmentText);
  if (!canonicalEntry || !canonicalSegment) {
    return -1;
  }

  let score = computeTokenOverlapScore(entryText, segmentText) * 10;
  if (canonicalSegment.includes(canonicalEntry) || canonicalEntry.includes(canonicalSegment)) {
    score += 4;
  }
  const entrySpeaker = normalizeSpeakerLabel(entry.speaker);
  const segmentSpeaker = normalizeSpeakerLabel(segment.speaker);
  if (entrySpeaker && segmentSpeaker && entrySpeaker === segmentSpeaker) {
    score += 5;
  }
  if (entry.text && segment.text && entry.text.includes(segment.text)) {
    score += 2;
  }
  return score;
}

function anchorSingleEntryToSegments(entry, segments, maxTextLength = 420) {
  if (!entry?.text || !segments?.length) {
    return entry;
  }
  const entryLength = cleanLine(entry.text, maxTextLength).length;
  let best = null;
  for (const segment of segments) {
    const score = scoreSingleEntryAgainstSegment(entry, segment);
    if (!best || score > best.score) {
      best = { segment, score };
    }
  }
  if (!best || best.score < 6) {
    return entry;
  }
  const segmentText = cleanLine(best.segment.text, maxTextLength);
  const segmentLength = segmentText.length;
  if (!segmentText || segmentLength < 12) {
    return entry;
  }
  if (entryLength >= 40 && segmentLength < Math.max(18, Math.floor(entryLength * 0.45))) {
    return entry;
  }
  const speaker = best.segment.speaker || entry.speaker;
  const text = segmentText;
  return speaker ? { speaker, text } : { text };
}

function scoreDialogueEntryAgainstWindow(entry, windowSegments) {
  const entryText = formatSpeakerTextEntry(entry);
  const windowText = windowSegments.map((segment) => formatSegmentAsSpeakerText(segment)).join(" ");
  const overlap = computeTokenOverlapScore(entryText, windowText);
  const entrySpeakers = new Set(extractInlineSpeakerNames(entryText).map((speaker) => normalizeSpeakerLabel(speaker)));
  const windowSpeakers = new Set(windowSegments.map((segment) => normalizeSpeakerLabel(segment.speaker)).filter(Boolean));
  let speakerOverlap = 0;
  for (const speaker of entrySpeakers) {
    if (windowSpeakers.has(speaker)) {
      speakerOverlap += 1;
    }
  }
  let score = overlap * 10;
  if (speakerOverlap) {
    score += speakerOverlap * 3;
  }
  if (windowSpeakers.size >= 2) {
    score += 2;
  }
  const canonicalEntry = canonicalizeEntryText(entryText);
  const canonicalWindow = canonicalizeEntryText(windowText);
  if (canonicalWindow.includes(canonicalEntry) || canonicalEntry.includes(canonicalWindow)) {
    score += 4;
  }
  return score;
}

function anchorDialogueEntryToSegments(entry, segments) {
  if (!entry?.text || !segments?.length) {
    return entry;
  }
  if (entry?.source_window_id) {
    return entry;
  }
  let best = null;
  for (let index = 0; index < segments.length; index += 1) {
    for (let size = 2; size <= 4 && index + size <= segments.length; size += 1) {
      const windowSegments = segments.slice(index, index + size);
      const distinctSpeakers = new Set(windowSegments.map((segment) => normalizeSpeakerLabel(segment.speaker)).filter(Boolean));
      if (distinctSpeakers.size < 2) {
        continue;
      }
      const score = scoreDialogueEntryAgainstWindow(entry, windowSegments);
      if (!best || score > best.score) {
        best = { windowSegments, score };
      }
    }
  }
  if (!best || best.score < 7) {
    return entry;
  }
  return {
    text: cleanLine(best.windowSegments.map((segment) => formatSegmentAsSpeakerText(segment)).join(" "), 720),
  };
}

function anchorWorkingNotesToNormalizedSegments(workingNotes, normalizedTranscript) {
  if (!workingNotes?.sections?.length || !normalizedTranscript?.segments?.length) {
    return workingNotes;
  }
  const segments = normalizedTranscript.segments;
  const dialogueWindowLookup = buildDialogueWindowLookup(normalizedTranscript.dialogueWindows || []);
  return {
    ...workingNotes,
    sections: workingNotes.sections.map((section) => {
      const { dialogue: _legacyDialogue, dialogue_windows: _legacyDialogueWindows, ...nextSection } = section;
      const explicitDialogueRefs = readDialogueWindowSelectionList(section.dialogue_windows, 3);
      const dialogueWindows = materializeDialogueWindowRefs(
        explicitDialogueRefs,
        dialogueWindowLookup,
        3,
      );
      const dialogue = materializeDialogueEntriesFromWindowRefs(dialogueWindows, 3);
      return {
        ...nextSection,
        ...(dialogueWindows.length ? { dialogue_windows: dialogueWindows } : {}),
        evidence: readSpeakerTextList(
          (section.evidence || []).map((entry) => anchorSingleEntryToSegments(entry, segments, 320)),
          6,
          320,
        ),
        ...(dialogue.length ? { dialogue } : {}),
        sparks: readSpeakerTextList(
          (section.sparks || []).map((entry) => anchorSingleEntryToSegments(entry, segments, 420)),
          4,
          420,
        ),
      };
    }),
  };
}

function isEntryCoveredByReference(entry, references) {
  const candidate = canonicalizeEntryText(formatSpeakerTextEntry(entry));
  if (!candidate || candidate.length < 12) {
    return false;
  }
  return references.some((reference) => {
    const normalizedReference = canonicalizeEntryText(formatSpeakerTextEntry(reference));
    return normalizedReference.includes(candidate) || candidate.includes(normalizedReference);
  });
}

function dedupeAndCapEntries(evidence, quotes, dialogue) {
  const normalizedDialogue = normalizeDialogueEntries(dialogue, 3);

  // Rule 1: Quotes over 150 chars are probably evidence, not punchy quotes.
  const shortQuotes = [];
  const overflowEvidence = [...(evidence || [])];
  for (const entry of quotes || []) {
    if (cleanLine(formatSpeakerTextEntry(entry), 500).length > 150) {
      overflowEvidence.push(entry);
    } else {
      shortQuotes.push(entry);
    }
  }

  // Rule 2: Dialogue with only 1 speaker mention is probably evidence.
  const realDialogue = [];
  for (const entry of normalizedDialogue) {
    if (countInlineSpeakerMentions(formatSpeakerTextEntry(entry)) < 2) {
      overflowEvidence.push(entry);
    } else {
      realDialogue.push(entry);
    }
  }

  // Rule 3: Dedupe — dialogue wins over quotes, quotes win over evidence.
  const dedupedQuotes = shortQuotes.filter((entry) => !isEntryCoveredByReference(entry, realDialogue));
  const dedupedEvidence = overflowEvidence.filter(
    (entry) => !isEntryCoveredByReference(entry, realDialogue) && !isEntryCoveredByReference(entry, dedupedQuotes),
  );

  // Rule 4: Cap counts.
  return {
    evidence: dedupedEvidence.slice(0, 6),
    quotes: dedupedQuotes.slice(0, 4),
    dialogue: realDialogue.slice(0, 3),
  };
}

function scoreQuoteEntry(entry) {
  const text = formatSpeakerTextEntry(entry);
  const length = cleanLine(text, 500).length;
  const punctuationCount = (text.match(/[！？?!]/g) || []).length;
  const imageryCueCount = (text.match(/(像|不是|就是|太|真|根本|只要|没办法|凭什么|我不|我就|谁来|悬崖|毒药|狠角色|找回|退一步|actually|literally|honestly|seriously|the problem is|the truth is|the point is|the thing is|no idea|so awesome|really|just)/gi) || []).length;
  const colloquialCueCount = (text.match(/(我|你|他|她|我们|吧|啊|呀|呢|吗|呗|真的|太|就)/g) || []).length;
  const englishColloquialCueCount = (text.match(/\b(I|we|you|it's|that's|don't|can't|won't|I'm|we're|you'll|really|just|so|very)\b/gi) || []).length;
  const explanatoryCueCount = (text.match(/(因为|所以|比如|例如|其实|当时|后来|通过|背后|意味着|说明|逻辑|原因|背景|场景|经历|故事|for example|for instance|this allows|this means|the reason|in this video|first|second|third|step|system)/gi) || []).length;
  const sentenceCount = String(text).split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean).length;
  let score = 0;
  if (length >= 10 && length <= 90) {
    score += 10;
  } else if (length <= 140) {
    score += 6;
  } else if (length <= 190) {
    score += 1;
  } else {
    score -= 6;
  }
  score += punctuationCount * 2;
  score += imageryCueCount * 2;
  score += Math.min(colloquialCueCount, 6);
  score += Math.min(englishColloquialCueCount, 6);
  score -= explanatoryCueCount * 2;
  if (countInlineSpeakerMentions(text) >= 2) {
    score -= 5;
  }
  if (sentenceCount >= 3 && imageryCueCount === 0) {
    score -= 4;
  }
  return score;
}

function cleanQuoteText(text) {
  return cleanLine(
    String(text || "")
      .replace(/^(?:哈哈哈+|哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸|呃|嗯|啊|哦|唉)[，,。\s]*/u, "")
      .replace(/[，,\s]*(?:哈哈哈+|哈哈|呵呵|嘿嘿|嗯|啊|哦|呃|欸|诶)+$/u, "")
      .replace(/\s+/g, " "),
    360,
  );
}

function normalizeQuoteSpeaker(input) {
  const speaker = cleanLine(input, 40);
  if (!speaker || isGenericSpeakerLabelValue(speaker) || isClearlyNonNameAliasCandidate(speaker)) {
    return "";
  }
  if (isLikelySpeakerName(speaker)) {
    return speaker;
  }
  if (/^[A-Za-z][A-Za-z.'-]{0,20}(?:\s+[A-Za-z][A-Za-z.'-]{0,20}){0,2}$/.test(speaker)) {
    return speaker;
  }
  return "";
}

function normalizeQuoteEntry(entry) {
  if (!entry?.text) {
    return null;
  }
  const text = cleanQuoteText(entry.text);
  if (!text) {
    return null;
  }
  const speaker = normalizeQuoteSpeaker(entry.speaker);
  return speaker ? { speaker, text } : { text };
}

function splitQuoteEntryIntoSentences(text) {
  const parts = String(text || "").match(/[^。！？!?；;]+[。！？!?；;]?/g) || [];
  return parts
    .map((part) => cleanQuoteText(part.replace(/[；;]+/g, "。")))
    .filter(Boolean);
}

function extractQuotedQuoteFragments(text) {
  const fragments = [];
  for (const match of String(text || "").matchAll(/[“"]([^”"\n]{6,220})[”"]/g)) {
    const candidate = cleanQuoteText(match[1]);
    if (candidate) {
      fragments.push(candidate);
    }
  }
  return fragments;
}

function expandQuoteFragments(entry) {
  const normalized = normalizeQuoteEntry(entry);
  if (!normalized?.text) {
    return [];
  }

  const sentences = splitQuoteEntryIntoSentences(normalized.text);
  const fragments = [];
  const seen = new Set();
  const pushFragment = (text) => {
    const candidate = normalizeQuoteEntry({
      ...(normalized.speaker ? { speaker: normalized.speaker } : {}),
      text,
    });
    const key = `${candidate?.speaker || ""}::${candidate?.text || ""}`;
    if (!candidate?.text || seen.has(key)) {
      return;
    }
    seen.add(key);
    fragments.push(candidate);
  };

  pushFragment(normalized.text);
  for (const fragment of extractQuotedQuoteFragments(normalized.text)) {
    pushFragment(fragment);
  }
  for (let index = 0; index < sentences.length; index += 1) {
    pushFragment(sentences[index]);
    if (index + 1 < sentences.length) {
      pushFragment(`${sentences[index]} ${sentences[index + 1]}`);
    }
  }

  return fragments;
}

function isLikelyDirectQuoteEntry(entry) {
  const normalized = normalizeQuoteEntry(entry);
  if (!normalized?.text) {
    return false;
  }
  const text = normalized.text;
  const fullText = formatSpeakerTextEntry(normalized);
  const sentenceCount = text.split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean).length;
  const inlineSpeakerNames = extractInlineSpeakerNames(text);
  const firstPersonCount = (text.match(/(我|我们|咱|你|你们|他妈|真的|太|吗|呢|吧|\bI\b|\bwe\b|\byou\b|\breally\b|\bjust\b|\bactually\b|\bhonestly\b)/gi) || []).length;
  const colloquialCueCount = (text.match(/(不是|就是|真的|太|吗|呢|吧|actually|honestly|literally|really|just|the problem is|the truth is|the point is|no idea|so awesome)/gi) || []).length;
  if (sentenceCount > 2) {
    return false;
  }
  if (text.length > 180) {
    return false;
  }
  if (/^[^，。；：:\s]{1,16}(?:认为|指出|提到|表示|观察到|强调|分享|坦言|解释|总结|提及)/u.test(text)) {
    return false;
  }
  if (/^(?:据|关于|对于|通过|围绕|节目|本期|这一节)/u.test(text)) {
    return false;
  }
  if (inlineSpeakerNames.length === 0 && firstPersonCount === 0 && !/[！？?!]/.test(fullText)) {
    return false;
  }
  if (!normalized.speaker && firstPersonCount === 0 && colloquialCueCount < 2 && !/[！？?!]/.test(fullText)) {
    return false;
  }
  if ((text.match(/(我|你|他|她|我们|他们|不是|就是|真的|太|吗|呢|吧)/g) || []).length >= 1) {
    return true;
  }
  if (colloquialCueCount >= 2) {
    return true;
  }
  if (!normalized.speaker && firstPersonCount >= 1) {
    return true;
  }
  if (/[！？?!]/.test(fullText)) {
    return true;
  }
  if (normalized.speaker) {
    return true;
  }
  return false;
}

function isLikelyForcefulMonologueQuote(entry) {
  const normalized = normalizeQuoteEntry(entry);
  const text = normalized?.text || "";
  if (!text || normalized?.speaker) {
    return false;
  }
  return /^(the problem is|the truth is|the point is|here's the thing|you will|I think|this is why)\b/i.test(text);
}

function scoreEvidenceEntry(entry) {
  const text = formatSpeakerTextEntry(entry);
  const length = cleanLine(text, 500).length;
  const explanationCueCount = (text.match(/(因为|所以|比如|例如|其实|当时|后来|通过|背后|意味着|说明|逻辑|原因|结果|然后|具体|场景|经历|故事)/g) || []).length;
  const detailCueCount = (text.match(/(\d+|学校|广告|播客|领导|同学|朋友|大会|杂志|牛仔裤|避孕药|密室|专场|伊朗|特朗普|Taylor|Sydney)/g) || []).length;
  let score = 0;
  if (length >= 40 && length <= 280) {
    score += 5;
  } else if (length > 280) {
    score += 2;
  }
  score += explanationCueCount * 2;
  score += Math.min(detailCueCount, 4);
  if (countInlineSpeakerMentions(text) >= 2) {
    score -= 4;
  }
  return score;
}

function dedupeSelectedQuotes(entries) {
  const ranked = [...(entries || [])]
    .map((entry) => normalizeQuoteEntry(entry))
    .filter(Boolean)
    .map((entry) => ({ entry, score: scoreQuoteEntry(entry) }))
    .sort((left, right) => right.score - left.score);
  const kept = [];
  for (const item of ranked) {
    if (isEntryCoveredByReference(item.entry, kept)) {
      continue;
    }
    kept.push(item.entry);
  }
  return kept;
}

function buildRankedRecoverableQuoteCandidates(quotes, evidence, dialogue) {
  const baseQuotes = (quotes || []).map((entry) => normalizeQuoteEntry(entry)).filter(Boolean);
  const normalizedQuotes = (quotes || []).flatMap((entry) => expandQuoteFragments(entry)).filter(Boolean);
  const normalizedEvidence = (evidence || []).flatMap((entry) => expandQuoteFragments(entry)).filter(Boolean);
  const candidateMap = new Map();
  for (const entry of [...normalizedQuotes, ...normalizedEvidence]) {
    const normalizedEntry = normalizeQuoteEntry(entry);
    const key = `${normalizedEntry?.speaker || ""}::${normalizedEntry?.text || ""}`;
    if (
      !normalizedEntry?.text ||
      (!isLikelyDirectQuoteEntry(normalizedEntry) && !isLikelyForcefulMonologueQuote(normalizedEntry)) ||
      candidateMap.has(key) ||
      isEntryCoveredByReference(normalizedEntry, dialogue || [])
    ) {
      continue;
    }
    candidateMap.set(key, normalizedEntry);
  }

  const ranked = [...candidateMap.values()]
    .map((entry) => ({ entry, score: scoreQuoteEntry(entry) }))
    .sort((left, right) => right.score - left.score);
  return {
    baseQuotes,
    ranked,
    hasAnchoredQuotes: baseQuotes.some((entry) => isLikelyDirectQuoteEntry(entry)),
  };
}

function rebalanceQuoteEntries(quotes, evidence, dialogue) {
  const { baseQuotes, ranked, hasAnchoredQuotes } = buildRankedRecoverableQuoteCandidates(quotes, evidence, dialogue);
  const fallbackTargetCount =
    baseQuotes.length > 0
      ? baseQuotes.length
      : (dialogue || []).length
        ? 1
        : Math.min(ranked.length, 2);
  const targetCount = Math.min(
    Math.max(
      baseQuotes.filter((entry) => isLikelyDirectQuoteEntry(entry)).length,
      ranked.length ? Math.min(ranked.length, fallbackTargetCount) : 0,
    ),
    4,
  );

  const selected = [];
  for (const item of ranked) {
    const minScore = hasAnchoredQuotes ? (selected.length === 0 ? 9 : 7) : (selected.length === 0 ? 6 : 5);
    if (item.score < minScore) {
      continue;
    }
    selected.push(item.entry);
    if (selected.length >= targetCount) {
      break;
    }
  }

  return dedupeSelectedQuotes(selected).slice(0, 4);
}

function recoverFloorQuoteEntries(quotes, evidence, dialogue) {
  if ((dialogue || []).length) {
    return [];
  }
  const { ranked } = buildRankedRecoverableQuoteCandidates(quotes, evidence, dialogue);
  const floorCandidate = ranked.find((item) => item.score >= 4);
  return floorCandidate ? [floorCandidate.entry] : [];
}

function rebalanceEvidenceEntries(evidence, quotes) {
  const quoteSet = new Set((quotes || []).map((entry) => `${entry.speaker || ""}::${entry.text}`));
  const filtered = (evidence || []).filter((entry) => !quoteSet.has(`${entry.speaker || ""}::${entry.text}`));
  return filtered
    .filter((entry) => scoreEvidenceEntry(entry) >= scoreQuoteEntry(entry) - 1)
    .sort((left, right) => scoreEvidenceEntry(right) - scoreEvidenceEntry(left))
    .slice(0, 6);
}

function findBestMatchingWorkingNotesSection(draftSection, workingNotesSections, index) {
  const heading = cleanLine(draftSection?.heading, 60);
  if (heading) {
    const exact = (workingNotesSections || []).find((section) => cleanLine(section.heading, 60) === heading);
    if (exact) {
      return exact;
    }
  }
  return (workingNotesSections || [])[index] || null;
}

function inferStableSectionThemeBucket(section) {
  const text = [section?.heading, section?.gist, ...(section?.claims || [])].map((value) => cleanLine(value, 180)).filter(Boolean).join(" ");
  if (!text) {
    return "";
  }
  if (/(专场|创作|喜剧|段子|文本|技巧|表达|舞台|写段子|脱口秀)/u.test(text)) {
    return "creation";
  }
  if (/(空姐|职场|工作|上班|领导|请假|规则|福利|公司|航班)/u.test(text)) {
    return "work";
  }
  if (/(能量|密室|生活方式|生活状态|充电|延迟满足|高能量|休息|朋友)/u.test(text)) {
    return "energy";
  }
  if (/(边界|冲突|取舍|判断|原则|风险|共识|沟通)/u.test(text)) {
    return "philosophy";
  }
  if (/(父母|家庭|妈妈|爸爸|家里|成长|底色)/u.test(text)) {
    return "family";
  }
  if (/(健康|休息|饮食|睡眠|运动|状态|恢复|wellbeing)/iu.test(text)) {
    return "wellbeing";
  }
  if (/(社群|校园|协作|组织|纪律|规则|community)/iu.test(text)) {
    return "community";
  }
  if (/(资源|权力|资产|选择权|分配|议程|power)/iu.test(text)) {
    return "class_power";
  }
  return "";
}

function dedupeCompactStringList(values, maxItems = 6, maxItemLength = 220) {
  const seen = new Set();
  const output = [];
  for (const value of values || []) {
    const candidate = cleanLine(value, maxItemLength);
    if (!candidate || seen.has(candidate)) {
      continue;
    }
    seen.add(candidate);
    output.push(candidate);
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function dedupeDialogueWindowsForSection(windows, maxItems = 3) {
  const seen = new Set();
  const output = [];
  for (const window of windows || []) {
    const windowId = cleanLine(window?.window_id, 80);
    if (!windowId || seen.has(windowId)) {
      continue;
    }
    seen.add(windowId);
    output.push(window);
    if (output.length >= maxItems) {
      break;
    }
  }
  return output;
}

function mergeWorkingNotesSectionPair(left, right) {
  const mergedDialogueWindows = dedupeDialogueWindowsForSection([...(left?.dialogue_windows || []), ...(right?.dialogue_windows || [])], 3);
  const mergedDialogue = materializeDialogueEntriesFromWindowRefs(mergedDialogueWindows, 3);
  return {
    heading: cleanLine(left?.heading || right?.heading, 60),
    gist: cleanLine([left?.gist, right?.gist].filter(Boolean).join(" "), 240),
    claims: dedupeCompactStringList([...(left?.claims || []), ...(right?.claims || [])], 6, 220),
    evidence: readSpeakerTextList([...(left?.evidence || []), ...(right?.evidence || [])], 6, 320),
    ...(mergedDialogueWindows.length ? { dialogue_windows: mergedDialogueWindows } : {}),
    ...(mergedDialogue.length ? { dialogue: mergedDialogue } : {}),
    sparks: readSpeakerTextList([...(left?.sparks || []), ...(right?.sparks || [])], 4, 420),
  };
}

function stabilizeWorkingNotesSections(sections, maxSections = 5) {
  let nextSections = [...(sections || [])];
  while (nextSections.length > maxSections) {
    let mergeIndex = -1;
    for (let index = 0; index < nextSections.length - 1; index += 1) {
      const leftBucket = inferStableSectionThemeBucket(nextSections[index]);
      const rightBucket = inferStableSectionThemeBucket(nextSections[index + 1]);
      if (leftBucket && rightBucket && leftBucket === rightBucket) {
        mergeIndex = index;
        break;
      }
    }
    if (mergeIndex === -1) {
      mergeIndex = nextSections.length - 2;
    }
    nextSections.splice(
      mergeIndex,
      2,
      mergeWorkingNotesSectionPair(nextSections[mergeIndex], nextSections[mergeIndex + 1]),
    );
  }
  return nextSections;
}

function normalizeSectionMatchKey(value) {
  return cleanLine(value, 80)
    .replace(/[\s\u3000]+/g, "")
    .replace(/[^\p{L}\p{N}\u4e00-\u9fa5]+/gu, "");
}

function findBestMatchingDraftSectionForNotes(noteSection, draftSections, index, usedIndexes = new Set()) {
  const noteKey = normalizeSectionMatchKey(noteSection?.heading);
  if (noteKey) {
    const exactIndex = (draftSections || []).findIndex(
      (section, sectionIndex) => !usedIndexes.has(sectionIndex) && normalizeSectionMatchKey(section?.heading) === noteKey,
    );
    if (exactIndex >= 0) {
      return { section: draftSections[exactIndex], index: exactIndex };
    }
    const fuzzyIndex = (draftSections || []).findIndex((section, sectionIndex) => {
      if (usedIndexes.has(sectionIndex)) {
        return false;
      }
      const draftKey = normalizeSectionMatchKey(section?.heading);
      return draftKey && (draftKey.includes(noteKey) || noteKey.includes(draftKey));
    });
    if (fuzzyIndex >= 0) {
      return { section: draftSections[fuzzyIndex], index: fuzzyIndex };
    }
  }
  return null;
}

function mergeDialogueCandidates(draftDialogue, noteDialogue) {
  const preferred = noteDialogue?.length ? noteDialogue : draftDialogue;
  return normalizeDialogueEntries([...(preferred || [])], 3);
}

function isQuoteLikeSupportLine(line) {
  const candidate = cleanLine(line, 400);
  if (!candidate) {
    return false;
  }
  if (/^[^：:\n]{1,24}[：:]/.test(candidate)) {
    return true;
  }
  const sentenceCount = candidate.split(/[。！？!?]/).map((item) => item.trim()).filter(Boolean).length;
  const firstPersonCount = (candidate.match(/(我|你|他|她|我们|他们|真的|就是|哈哈)/g) || []).length;
  return candidate.length > 90 && sentenceCount >= 2 && firstPersonCount >= 3;
}

function filterSupportLinesAgainstEntries(lines, entries) {
  return (lines || []).filter((line) => !isQuoteLikeSupportLine(line) && !isEntryCoveredByReference({ text: line }, entries || []));
}

function enrichDraftFromWorkingNotes(bookletDraft, workingNotes, normalizedTranscript = null) {
  if (!bookletDraft?.sections?.length || !workingNotes?.sections?.length) {
    return bookletDraft;
  }

  const usedDraftIndexes = new Set();
  const sections = workingNotes.sections.map((noteSection, index) => {
    const matchedDraft = findBestMatchingDraftSectionForNotes(noteSection, bookletDraft.sections, index, usedDraftIndexes);
    const section = matchedDraft?.section || { id: `section_${index + 1}` };
    if (matchedDraft) {
      usedDraftIndexes.add(matchedDraft.index);
    }

    const stableClaims = readStringList(noteSection.claims, 6, 220);
    const noteEvidence = readSpeakerTextList(noteSection.evidence, 6, 360);
    const noteDialogue = normalizeDialogueEntries(
      readSpeakerTextList(noteSection.dialogue, 4, 720).map((entry) => trimDialogueEntryToSectionContext(entry, noteSection)),
      3,
    );
    const stableDialogueWindows = (section.dialogue_windows?.length ? section.dialogue_windows : noteSection.dialogue_windows || []).slice(0, 3);
    const dialogueRetentionLimit = resolveDraftDialogueRetentionLimit(stableDialogueWindows);
    const noteSparks = readSpeakerTextList(noteSection.sparks, 4, 360);

    const currentEvidenceEntries = readSpeakerTextList(section.evidence, 6, 360);
    const currentQuotes = readSpeakerTextList(section.quotes, 4, 360);
    const currentDialogue = normalizeDialogueEntries(readSpeakerTextList(section.dialogue, 4, 720), 3);
    const mergedDialogue = chooseSectionDialogueEntries(noteSection, noteDialogue, currentDialogue, normalizedTranscript, dialogueRetentionLimit);
    // Quotes should come from anchored sparks first; if notes provided none,
    // fall back to the draft quotes rather than promoting evidence summaries.
    const quoteCandidates = noteSparks.length ? noteSparks : currentQuotes;
    const evidenceCandidates = [...currentEvidenceEntries, ...noteEvidence];
    const rebalancedQuotes = rebalanceQuoteEntries(quoteCandidates, evidenceCandidates, mergedDialogue);
    const floorQuotes =
      !rebalancedQuotes.length && !mergedDialogue.length
        ? recoverFloorQuoteEntries(quoteCandidates, evidenceCandidates, mergedDialogue)
        : [];
    const surfacedQuotes = rebalancedQuotes.length ? rebalancedQuotes : floorQuotes;
    const rebalancedEvidence = rebalanceEvidenceEntries(evidenceCandidates, surfacedQuotes);

    const nextSection = { ...section };
    delete nextSection.dialogue_window_ids;
    delete nextSection.dialogue_windows;
    delete nextSection.dialogue;
    if (cleanLine(noteSection.heading, 80)) {
      nextSection.heading = cleanLine(noteSection.heading, 80);
    }
    nextSection.id = cleanLine(nextSection.id, 40) || `section_${index + 1}`;
    if (!cleanParagraph(nextSection.intro, 800) && cleanParagraph(noteSection.gist, 800)) {
      nextSection.intro = cleanParagraph(noteSection.gist, 800);
    }
    if (stableClaims.length) {
      nextSection.claims = stableClaims;
    }

    if (section.structureMode === "contrast") {
      const strongerWhy = filterSupportLinesAgainstEntries(
        mergeSupportLines(section.why || [], noteEvidence),
        [...(surfacedQuotes || []), ...(mergedDialogue || [])],
      );
      if (strongerWhy.length) {
        nextSection.why = strongerWhy;
      }
    } else {
      const strongerEvidence = filterSupportLinesAgainstEntries(
        mergeSupportLines(
          Array.isArray(section.evidence) ? section.evidence.filter((item) => typeof item === "string") : [],
          rebalancedEvidence,
        ),
        [...(surfacedQuotes || []), ...(mergedDialogue || [])],
      );
      if (strongerEvidence.length) {
        nextSection.evidence = strongerEvidence;
      }
    }

    if (surfacedQuotes.length) {
      nextSection.quotes = surfacedQuotes;
    }
    if (stableDialogueWindows.length) {
      nextSection.dialogue_windows = stableDialogueWindows;
      nextSection.dialogue_window_ids = stableDialogueWindows.map((entry) => entry.window_id);
      const groundedDialogue = mergedDialogue.length
        ? mergedDialogue
        : materializeDialogueEntriesFromWindowRefs(stableDialogueWindows, dialogueRetentionLimit);
      if (groundedDialogue.length) {
        nextSection.dialogue = groundedDialogue;
      }
    }

    return {
      ...nextSection,
      body: composeDraftSectionBody(nextSection),
    };
  });

  const dedupedSections = dedupeDialogueAcrossSections(sections).map((section) => ({
    ...section,
    body: composeDraftSectionBody(section),
  }));

  return {
    ...bookletDraft,
    sections: dedupedSections,
  };
}

function finalizeDraftContent(bookletDraft, workingNotes, { titleHint = "", speakerMap = new Map(), normalizedTranscript = null } = {}) {
  if (!bookletDraft) {
    return bookletDraft;
  }

  const mappedDraft = applySpeakerMapToDraft(bookletDraft, speakerMap);
  const aliasMap = buildNameAliasMap({
    sourceText: normalizedTranscript?.plainText || "",
    speakerRegistry: normalizedTranscript?.speakerRegistry || [],
    targetValue: mappedDraft,
    expectedSpeakerCount: countDistinctSpeakerSlots(normalizedTranscript),
  });
  const canonicalDraft = canonicalizeBookletDraftNames(mappedDraft, aliasMap);
  const enrichedDraft = stripUnresolvedGenericSpeakerLabelsFromDraft(
    enrichDraftFromWorkingNotes(canonicalDraft, workingNotes, normalizedTranscript),
  );

  return {
    ...enrichedDraft,
    title: chooseArtifactTitle(
      enrichedDraft?.title,
      workingNotes?.title || titleHint,
      {
        summary: workingNotes?.summary || [],
        sections: enrichedDraft?.sections || workingNotes?.sections || [],
      },
    ),
  };
}

export function previewFinalizedDraftContent(bookletDraft, workingNotes, options = {}) {
  return finalizeDraftContent(bookletDraft, workingNotes, options);
}

function readWorkingNotesFromUnknown(input, fallbackTitle, { dialogueWindowLookup = new Map() } = {}) {
  if (!input || typeof input !== "object") {
    return null;
  }
  const root = input;
  const summary = readStringList(root.summary, 7, 180);
  const sectionsRaw = Array.isArray(root.sections) ? root.sections : [];
  const sections = [];

  for (const item of sectionsRaw.slice(0, 8)) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const heading = cleanLine(item.heading, 60);
    const claims = readStringList(item.claims || item.bullets, 6, 180);
    const evidence = readSpeakerTextList(item.evidence || item.excerpts, 6, 320);
    const dialogueWindows = materializeDialogueWindowRefs(
      readDialogueWindowSelectionList(item.dialogue_windows, 3),
      dialogueWindowLookup,
      3,
    );
    const dialogue = materializeDialogueEntriesFromWindowRefs(dialogueWindows, 3);
    const sparks = readSpeakerTextList(item.sparks, 4, 420);
    const gist = cleanLine(item.gist, 240) || cleanLine(claims[0] || evidence[0]?.text || dialogue[0]?.text || sparks[0]?.text, 240);
    if (!heading || !gist || (!claims.length && !evidence.length && !dialogueWindows.length && !sparks.length)) {
      continue;
    }
    sections.push({
      heading,
      gist,
      claims,
      evidence,
      ...(dialogueWindows.length ? { dialogue_windows: dialogueWindows } : {}),
      ...(dialogue.length ? { dialogue } : {}),
      sparks,
    });
  }

  const stabilizedSections = stabilizeWorkingNotesSections(sections, 5);

  if (!summary.length || !stabilizedSections.length) {
    return null;
  }

  return {
    title: chooseArtifactTitle(root.title, fallbackTitle, { summary, sections: stabilizedSections }),
    summary,
    sections: stabilizedSections,
  };
}

export function normalizeWorkingNotes(input, fallbackTitle = "") {
  return readWorkingNotesFromUnknown(input, fallbackTitle);
}

export function normalizeBookletDraft(input, fallbackTitle = "", { dialogueWindowLookup = new Map() } = {}) {
  return readBookletDraftFromUnknown(input, fallbackTitle, { dialogueWindowLookup });
}

function readBookletDraftFromUnknown(input, fallbackTitle, { dialogueWindowLookup = new Map() } = {}) {
  if (!input || typeof input !== "object") {
    return null;
  }
  const root = input;
  const sectionsRaw = Array.isArray(root.sections) ? root.sections : [];
  const sections = [];

  for (let index = 0; index < sectionsRaw.length && index < 8; index += 1) {
    const item = sectionsRaw[index];
    if (!item || typeof item !== "object") {
      continue;
    }
    const id = cleanLine(item.id, 40) || `section_${index + 1}`;
    const heading = cleanLine(item.heading, 60);
    const intro = cleanParagraph(item.intro, 800);
    const conceptNote = cleanParagraph(item.conceptNote, 420);
    const claims = readStringList(item.claims, 6, 220);
    const why = readStringList(item.why, 5, 260);
    const butAlso = readStringList(item.butAlso, 5, 260);
    const dialogueWindows = materializeDialogueWindowRefs(
      readDialogueWindowSelectionList(item.dialogue_window_ids || item.dialogueWindowIds, 3),
      dialogueWindowLookup,
      3,
    );
    const dialogueCandidates = materializeDialogueEntriesFromWindowRefs(dialogueWindows, 3);
    const buckets = dedupeAndCapEntries(
      readSpeakerTextList(item.evidence, 6, 360),
      readSpeakerTextList(item.quotes, 4, 360),
      dialogueCandidates,
    );
    const evidence = buckets.evidence;
    const quotes = buckets.quotes;
    const dialogue = buckets.dialogue;
    const legacyBody = cleanBodyText(item.body, 4_000);
    const supportLines = mergeSupportLines(why, evidence);
    const hasStructuredContent = Boolean(intro || conceptNote || claims.length || supportLines.length || butAlso.length || quotes.length || dialogue.length);
    if (!heading || (!legacyBody && !hasStructuredContent)) {
      continue;
    }
    const section = { id, heading };
    if (intro) {
      section.intro = intro;
    }
    if (conceptNote) {
      section.conceptNote = conceptNote;
    }
    if (claims.length) {
      section.claims = claims;
    }
    if (supportLines.length) {
      section.why = supportLines;
    }
    if (butAlso.length) {
      section.butAlso = butAlso;
    }
    if (quotes.length) {
      section.quotes = quotes;
    }
    if (dialogueWindows.length) {
      section.dialogue_window_ids = dialogueWindows.map((entry) => entry.window_id);
      section.dialogue_windows = dialogueWindows;
      if (dialogue.length) {
        section.dialogue = dialogue;
      }
    }
    const normalizedSection = applySectionStructureMode(section);
    normalizedSection.body = legacyBody || composeDraftSectionBody(normalizedSection);
    sections.push(normalizedSection);
  }

  if (!sections.length) {
    return null;
  }

  return {
    title: chooseArtifactTitle(root.title, fallbackTitle, {
      sections,
      summary: sections.map((section) => section.intro || section.heading),
    }),
    sections,
  };
}

function buildWorkingNotesPromptPayload(workingNotes) {
  if (!workingNotes) {
    return workingNotes;
  }
  return {
    title: workingNotes.title,
    summary: workingNotes.summary,
    sections: (workingNotes.sections || []).map((section) => ({
      heading: section.heading,
      gist: section.gist,
      claims: section.claims || [],
      evidence: section.evidence || [],
      sparks: section.sparks || [],
      dialogue_windows: (section.dialogue_windows || []).map((entry) => ({
        window_id: entry.window_id,
        why: entry.why || "",
        segment_range: entry.segment_range,
        turns: entry.turns || [],
      })),
    })),
  };
}

function formatSpeakerText(entry) {
  if (!entry?.text) {
    return "";
  }
  return entry.speaker ? `${entry.speaker}：${entry.text}` : entry.text;
}

function mergeSupportLines(why, evidence) {
  const merged = [];
  const seen = new Set();
  for (const item of why || []) {
    const line = cleanParagraph(item, 260);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(line);
  }
  for (const entry of evidence || []) {
    const line = cleanParagraph(formatSpeakerText(entry), 360);
    const key = line.toLowerCase();
    if (!line || seen.has(key)) {
      continue;
    }
    seen.add(key);
    merged.push(line);
  }
  return merged.slice(0, 6);
}

function countInteractionSignals(lines) {
  const joined = (lines || []).join(" ");
  if (!joined) {
    return 0;
  }
  const patterns = [
    /不是.*而是/,
    /意味着/,
    /因此|所以/,
    /前提/,
    /代价/,
    /更准确地说/,
    /不能简单/,
    /但|不过/,
  ];
  return patterns.reduce((count, pattern) => count + (pattern.test(joined) ? 1 : 0), 0);
}

// We distinguish two section shapes at the draft layer:
// 1) argument-driven sections: the value is mainly in a claim + support + boundary structure.
//    These sections render better as "主要观点 / 为什么这么说 / 但也要看到".
// 2) situational sections: the value is mainly in scenes, anecdotes, reactions, and relationships.
//    These sections render better as "主要观点 / 主要论据与例子".
// The split is section-level, not episode-level, because one episode can contain both shapes.
function shouldUseContrastStructure(section) {
  const claimsCount = (section.claims || []).length;
  const whyCount = (section.why || []).length;
  const butAlsoCount = (section.butAlso || []).length;
  if (claimsCount >= 3 && whyCount >= 2 && butAlsoCount >= 1) {
    return true;
  }
  return false;
}

function applySectionStructureMode(section) {
  // If a section is not argument-driven enough, we collapse support back into
  // a broader evidence bucket so story-heavy or personality-heavy material
  // does not get forced into an over-analytical shape.
  if (shouldUseContrastStructure(section)) {
    return {
      ...section,
      structureMode: "contrast",
    };
  }
  return {
    ...section,
    evidence: section.why || [],
    why: [],
    butAlso: [],
    structureMode: "evidence",
  };
}

function composeLabeledParagraph(label, lines) {
  const filtered = lines.map((line) => cleanBodyText(line, 1_200)).filter(Boolean);
  if (!filtered.length) {
    return "";
  }
  return `${label}：${filtered.join("\n")}`;
}

function composeDraftSectionBody(section) {
  const paragraphs = [];
  if (section.intro) {
    paragraphs.push(composeLabeledParagraph("这一部分在讲什么", [section.intro]));
  }
  if (section.conceptNote) {
    paragraphs.push(composeLabeledParagraph("关键概念补充", [section.conceptNote]));
  }
  if (section.claims?.length || section.why?.length || section.butAlso?.length || section.evidence?.length) {
    const lines = [];
    if (section.claims?.length) {
      lines.push("主要观点");
      lines.push(...section.claims.map((claim) => `• ${claim}`));
    }
    if (section.why?.length) {
      lines.push("为什么这么说");
      lines.push(...section.why.map((item) => `• ${item}`));
    }
    if (section.butAlso?.length) {
      lines.push("但也要看到");
      lines.push(...section.butAlso.map((item) => `• ${item}`));
    }
    if (section.evidence?.length) {
      lines.push("主要论据与例子");
      lines.push(...section.evidence.map((item) => `• ${item}`));
    }
    paragraphs.push(composeLabeledParagraph("主要观点与论据", lines));
  }
  if (section.quotes?.length) {
    paragraphs.push(composeLabeledParagraph("原话摘录", section.quotes.map((entry) => `• ${formatSpeakerText(entry)}`)));
  }
  if (section.dialogue?.length) {
    paragraphs.push(composeLabeledParagraph("关键对话", section.dialogue.map((entry) => formatSpeakerText(entry))));
  }
  return paragraphs.filter(Boolean).join("\n\n");
}

function createStageCollector() {
  const stages = [];
  return {
    stages,
    pushStage(stage) {
      stages.push({
        ...stage,
        ts: new Date().toISOString(),
      });
    },
  };
}

async function createWorkingNotesFromLongTranscript({
  params,
  normalizedTranscript,
  titleHint,
  sourceTitleHint,
  stages,
  pushStage,
  jobId,
  createdAt,
  sourceRef,
} = {}) {
  const chunkLists = buildTopicChunksFromSegments(normalizedTranscript.segments, {
    minChars: LONG_MATERIAL_MIN_CHARS,
    targetChars: LONG_MATERIAL_TARGET_CHARS,
    maxChars: LONG_MATERIAL_MAX_CHARS,
    overlapRatio: LONG_MATERIAL_OVERLAP_RATIO,
  });
  if (!chunkLists.length) {
    throw new Error("长文本分段失败：没有生成可用的 chunk。");
  }
  const chunkIds = chunkLists.map((_, index) => `c${String(index + 1).padStart(2, "0")}`);
  const chunkTranscripts = chunkLists.map((segments, index) =>
    buildChunkNormalizedTranscript(normalizedTranscript, segments, chunkIds[index]),
  );
  const combinedDialogueWindows = chunkTranscripts.flatMap((chunk) => chunk.dialogueWindows || []);
  const normalizedWithChunks = {
    ...normalizedTranscript,
    dialogueWindows: combinedDialogueWindows,
    stats: {
      ...normalizedTranscript.stats,
      dialogue_window_count: combinedDialogueWindows.length,
    },
  };

  pushStage({
    stage: "segmentation",
    input: {
      source_type: "transcript_normalized",
      source_ref: sourceRef ?? null,
      normalized_chars: normalizedTranscript.stats.normalized_chars,
      segment_count: normalizedTranscript.stats.segment_count,
      chunk_count: chunkTranscripts.length,
      chunks: chunkTranscripts.map((chunk, index) => ({
        chunk_id: chunkIds[index],
        segment_range: [chunk.segments[0]?.index || 0, chunk.segments[chunk.segments.length - 1]?.index || 0],
        normalized_chars: chunk.plainText.length,
        dialogue_window_count: chunk.dialogueWindows?.length || 0,
      })),
    },
    config: {
      flow: "long_material_segmentation",
      segmentation: "topic_boundary_sequential",
      chunk_target_chars: LONG_MATERIAL_TARGET_CHARS,
      chunk_min_chars: LONG_MATERIAL_MIN_CHARS,
      chunk_max_chars: LONG_MATERIAL_MAX_CHARS,
      chunk_overlap_ratio: LONG_MATERIAL_OVERLAP_RATIO,
      min_sections_target: LONG_MATERIAL_MIN_SECTIONS,
      max_sections_target: LONG_MATERIAL_MAX_SECTIONS,
      execution_mode: "extension_local",
    },
  });

  const systemPrompt = params.settings.prompts?.wnSystem || DEFAULT_PROMPTS.wnSystem;
  const userTemplate = params.settings.prompts?.wnUser || DEFAULT_PROMPTS.wnUser;
  const sourceContextForPrompt = serializeSourceContextForPrompt(params.sourceContext);
  const chunkNotes = [];

  for (let index = 0; index < chunkTranscripts.length; index += 1) {
    const chunk = chunkTranscripts[index];
    pushStage({
      stage: "chunk_notes",
      input: {
        chunk_id: chunkIds[index],
        source_ref: sourceRef ?? null,
        segment_range: [chunk.segments[0]?.index || 0, chunk.segments[chunk.segments.length - 1]?.index || 0],
        normalized_chars: chunk.plainText.length,
        dialogue_window_count: chunk.dialogueWindows?.length || 0,
      },
      config: {
        flow: "transcript_chunk_to_working_notes",
        chunk_index: index + 1,
        execution_mode: "extension_local",
      },
    });

    const speakerHints = buildSpeakerHintsTextFromRegistry(chunk.speakerRegistry);
    const transcriptForPrompt = serializeNormalizedSegmentsForPrompt(chunk.segments);
    const dialogueWindowCatalog = serializeDialogueWindowCatalogForPrompt(chunk.dialogueWindows);

    const prompt = buildPrompt(userTemplate, {
      title: titleHint,
      language: params.language,
      sourceContext: sourceContextForPrompt,
      speakerHints,
      dialogueWindowCatalog,
      transcriptText: transcriptForPrompt,
    });

    const result = await callJsonChatCompletion({
      settings: params.settings,
      prompt,
      systemPrompt,
      temperature: params.settings.temperature ?? 0.2,
      pushStage,
    });
    const parsedWorkingNotes = readWorkingNotesFromUnknown(result.parsed, params.title, {
      dialogueWindowLookup: buildDialogueWindowLookup(chunk.dialogueWindows),
    });
    if (!parsedWorkingNotes) {
      throw new Error(`长文本第 ${index + 1} 段无法解析成合格的 Working Notes。`);
    }
    chunkNotes.push(parsedWorkingNotes);
  }

  const mergedNotes = mergeLongMaterialWorkingNotes(chunkNotes, params.title);
  const speakerMap = buildSpeakerMapFromSpeakerRegistry(normalizedTranscript.speakerRegistry);
  const mappedWorkingNotes = applySpeakerMapToWorkingNotes(mergedNotes, speakerMap);
  const nameAliasMap = buildNameAliasMap({
    sourceText: params.transcriptText,
    speakerRegistry: normalizedTranscript.speakerRegistry,
    targetValue: mappedWorkingNotes,
    expectedSpeakerCount: countDistinctSpeakerSlots(normalizedTranscript),
  });
  const canonicalWorkingNotes = canonicalizeWorkingNotesNames(mappedWorkingNotes, nameAliasMap);
  const workingNotes = anchorWorkingNotesToNormalizedSegments(canonicalWorkingNotes, normalizedWithChunks);
  stages[stages.length - 1].output.parse_ok = Boolean(workingNotes);
  if (!workingNotes) {
    throw new Error("长文本合并后未能生成合格的 Working Notes。");
  }

  return {
    job_id: jobId,
    status: "succeeded",
    created_at: createdAt,
    working_notes: workingNotes,
    normalized_transcript: normalizedWithChunks,
    stages,
    traceability: {
      source_type: "transcript",
      source_ref: sourceRef ?? "internal://source-ref",
      generated_at: new Date().toISOString(),
      speaker_hints: buildSpeakerHintsTextFromRegistry(normalizedTranscript.speakerRegistry),
      normalization_mode: normalizedTranscript.mode,
      segmentation: "topic_boundary_sequential",
      chunk_count: chunkTranscripts.length,
    },
  };
}

export async function createWorkingNotesFromTranscript(params) {
  const titleHint = cleanLine(params.titleHint || params.title, 180);
  const sourceTitleHint = cleanLine(params.sourceTitleHint || params.titleHint || params.title, 180);
  const normalizedTranscript = normalizeTranscriptInput(params.transcriptText, {
    titleHint: sourceTitleHint,
    shownotesText: params.sourceContext?.shownotesText || params.sourceContext?.shownotes_text || "",
  });
  if (normalizedTranscript.plainText.length > LONG_MATERIAL_HARD_CAP_CHARS) {
    throw new Error(`Transcript 太长了。当前上限是 ${LONG_MATERIAL_HARD_CAP_CHARS.toLocaleString()} 个字符。`);
  }
  const { stages, pushStage } = createStageCollector();
  const jobId = createLocalId("notes");
  const createdAt = new Date().toISOString();
  const sourceRef = typeof params.metadata?.episode_url === "string" ? params.metadata.episode_url : undefined;

  pushStage({
    stage: "transcript",
    input: {
      transcript_chars: params.transcriptText.length,
      source_type: "transcript",
      source_ref: sourceRef ?? null,
      transcript_preview: params.transcriptText,
    },
    config: {
      flow: "transcript_to_working_notes",
      one_pass: true,
      segmentation: "disabled",
      input_cap_chars: LLM_INPUT_MAX_CHARS,
      execution_mode: "extension_local",
    },
  });

  pushStage({
    stage: "normalization",
    input: {
      source_type: "transcript_normalized",
      source_ref: sourceRef ?? null,
      transcript_chars: normalizedTranscript.stats.normalized_chars,
      raw_transcript_chars: normalizedTranscript.stats.raw_chars,
      normalized_mode: normalizedTranscript.mode,
      segment_count: normalizedTranscript.stats.segment_count,
      named_speaker_count: normalizedTranscript.stats.named_speaker_count,
      timestamped_segment_count: normalizedTranscript.stats.timestamped_segment_count,
      dialogue_window_count: normalizedTranscript.stats.dialogue_window_count,
      normalized_transcript_preview: normalizedTranscript.plainText,
      normalized_segments_preview: JSON.stringify(normalizedTranscript.segments, null, 2),
      speaker_registry_preview: JSON.stringify(normalizedTranscript.speakerRegistry || [], null, 2),
      dialogue_windows_preview: JSON.stringify(normalizedTranscript.dialogueWindows || [], null, 2),
    },
    config: {
      flow: "transcript_normalization",
      execution_mode: "extension_local",
      segment_source: normalizedTranscript.mode,
    },
  });

  if (normalizedTranscript.plainText.length > LLM_INPUT_MAX_CHARS) {
    return createWorkingNotesFromLongTranscript({
      params,
      normalizedTranscript,
      titleHint,
      sourceTitleHint,
      stages,
      pushStage,
      jobId,
      createdAt,
      sourceRef,
    });
  }

  const systemPrompt = params.settings.prompts?.wnSystem || DEFAULT_PROMPTS.wnSystem;
  const userTemplate = params.settings.prompts?.wnUser || DEFAULT_PROMPTS.wnUser;
  const speakerMap = buildSpeakerMapFromSpeakerRegistry(normalizedTranscript.speakerRegistry);
  const speakerHints = buildSpeakerHintsTextFromRegistry(normalizedTranscript.speakerRegistry);
  const transcriptForPrompt = serializeNormalizedSegmentsForPrompt(normalizedTranscript.segments);
  const dialogueWindowCatalog = serializeDialogueWindowCatalogForPrompt(normalizedTranscript.dialogueWindows);
  const sourceContextForPrompt = serializeSourceContextForPrompt(params.sourceContext);

  const prompt = buildPrompt(userTemplate, {
    title: titleHint,
    language: params.language,
    sourceContext: sourceContextForPrompt,
    speakerHints,
    dialogueWindowCatalog,
    transcriptText: transcriptForPrompt,
  });

  const result = await callJsonChatCompletion({
    settings: params.settings,
    prompt,
    systemPrompt,
    temperature: params.settings.temperature ?? 0.2,
    pushStage,
  });
  const parsedWorkingNotes = readWorkingNotesFromUnknown(result.parsed, params.title, {
    dialogueWindowLookup: buildDialogueWindowLookup(normalizedTranscript.dialogueWindows),
  });
  const mappedWorkingNotes = applySpeakerMapToWorkingNotes(parsedWorkingNotes, speakerMap);
  const nameAliasMap = buildNameAliasMap({
    sourceText: params.transcriptText,
    speakerRegistry: normalizedTranscript.speakerRegistry,
    targetValue: mappedWorkingNotes,
    expectedSpeakerCount: countDistinctSpeakerSlots(normalizedTranscript),
  });
  const canonicalWorkingNotes = canonicalizeWorkingNotesNames(mappedWorkingNotes, nameAliasMap);
  const workingNotes = anchorWorkingNotesToNormalizedSegments(canonicalWorkingNotes, normalizedTranscript);
  stages[stages.length - 1].output.parse_ok = Boolean(workingNotes);

  if (!workingNotes) {
    throw new Error("模型返回了内容，但没法解析成合格的 Working Notes。");
  }

  return {
    job_id: jobId,
    status: "succeeded",
    created_at: createdAt,
    working_notes: workingNotes,
    normalized_transcript: normalizedTranscript,
    stages,
    traceability: {
      source_type: "transcript",
      source_ref: sourceRef ?? "internal://source-ref",
      generated_at: new Date().toISOString(),
      speaker_hints: speakerHints,
      normalization_mode: normalizedTranscript.mode,
    },
  };
}

export async function createBookletDraftFromWorkingNotes(params) {
  const { stages, pushStage } = createStageCollector();
  const jobId = createLocalId("draft");
  const createdAt = new Date().toISOString();
  const sourceRef = typeof params.metadata?.episode_url === "string" ? params.metadata.episode_url : undefined;
  const titleHint = cleanLine(params.titleHint || params.workingNotes?.title || params.title, 180);
  const preparedWorkingNotes = anchorWorkingNotesToNormalizedSegments(
    params.workingNotes,
    params.normalizedTranscript || null,
  );

  pushStage({
    stage: "normalization",
    input: {
      source_type: "working_notes",
      source_ref: sourceRef ?? null,
      notes_section_count: preparedWorkingNotes.sections.length,
      working_notes_preview: JSON.stringify(preparedWorkingNotes, null, 2),
    },
    config: {
      flow: "working_notes_to_booklet_draft",
      one_pass: true,
      execution_mode: "extension_local",
    },
  });

  const systemPrompt = params.settings.prompts?.draftSystem || DEFAULT_PROMPTS.draftSystem;
  const userTemplate = params.settings.prompts?.draftUser || DEFAULT_PROMPTS.draftUser;
  const promptWorkingNotes = buildWorkingNotesPromptPayload(preparedWorkingNotes);

  const prompt = buildPrompt(userTemplate, {
    title: titleHint,
    language: params.language,
    workingNotes: promptWorkingNotes,
  });

  const result = await callJsonChatCompletion({
    settings: params.settings,
    prompt,
    systemPrompt,
    temperature: params.settings.temperature ?? 0.3,
    pushStage,
  });
  const speakerMap = buildSpeakerMapFromSpeakerRegistry(params.normalizedTranscript?.speakerRegistry || []);
  const parsedDraft = readBookletDraftFromUnknown(result.parsed, preparedWorkingNotes?.title || params.title, {
    dialogueWindowLookup: buildDialogueWindowLookup(params.normalizedTranscript?.dialogueWindows || []),
  });
  const bookletDraft = finalizeDraftContent(parsedDraft, preparedWorkingNotes, {
    titleHint,
    speakerMap,
    normalizedTranscript: params.normalizedTranscript || null,
  });
  stages[stages.length - 1].output.parse_ok = Boolean(bookletDraft);

  if (!bookletDraft) {
    throw new Error("模型返回了内容，但没法解析成合格的 Booklet Draft。");
  }

  return {
    job_id: jobId,
    status: "succeeded",
    created_at: createdAt,
    booklet_draft: bookletDraft,
    stages,
    traceability: {
      source_type: "working_notes",
      source_ref: sourceRef ?? "internal://source-ref",
      generated_at: new Date().toISOString(),
    },
  };
}
