import {
  chooseValidatedExportTitle,
  isGenericSpeakerLabelValue,
  normalizeSpeakerLabel,
} from "./shared-text.js";
import { convertToPinyin } from "./vendor/tiny-pinyin.js";

const encoder = new TextEncoder();
const crcTable = new Uint32Array(256);
const PARTICIPANT_DISPLAY_MIN_CONFIDENCE = 0.35;
const PARTICIPANT_DISPLAY_MIN_LABEL_HITS = 2;
const PARTICIPANT_DISPLAY_MIN_TURNS = 3;
const DIALOGUE_FLOOR_MAX_WINDOWS = 2;
const DIALOGUE_FLOOR_MAX_TOKENS = 28;
const SPEAKER_BASELINE_MODE = true;
const SPEAKER_EXPERIMENT_SHORTFORM_MODE = false;
const SPEAKER_EXPERIMENT_PINYIN_MODE = true;

for (let index = 0; index < 256; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  crcTable[index] = value >>> 0;
}

function createLocalId(prefix) {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

function escapeXml(input) {
  return String(input || "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")
    .replaceAll("'", "&apos;");
}

function cleanLine(input, maxLength = 180) {
  return String(input || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanBlockText(input, maxLength = 24000) {
  return String(input || "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim()
    .slice(0, maxLength);
}

function sanitizeFileStem(input, maxLength = 120) {
  return String(input || "")
    .trim()
    .replace(/\.epub$/i, "")
    .replace(/[\\/:：*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, maxLength)
    .trim();
}

export function buildEpubFileName(title, fallbackId) {
  const safeTitle = sanitizeFileStem(title, 120);
  if (safeTitle) {
    return `${safeTitle}.epub`;
  }
  return `${fallbackId}.epub`;
}

function normalizeParticipantCandidate(input) {
  return cleanLine(
    String(input || "")
      .replace(/^(?:本期人物|本期主播|主播|主持人|嘉宾|本期嘉宾|host|hosts?|guest|guests?|participants?)\s*[:：]?\s*/iu, "")
      .replace(/\s*(?:老师|教授|博士|女士|先生)\s*$/u, "")
      .replace(/\s*(?:international|political|researcher|producer|editor)\s*$/iu, "")
      .replace(/^[\s"'“”‘’（）()【】\[\]<>《》\-]+|[\s"'“”‘’（）()【】\[\]<>《》\-]+$/gu, ""),
    32,
  );
}

function cleanShownotesParticipantLine(input) {
  return cleanLine(String(input || "").replace(/^[^\u4e00-\u9fa5A-Za-z0-9]+/u, ""), 160);
}

function looksLikeShownotesSectionHeading(input) {
  const candidate = cleanShownotesParticipantLine(input);
  if (!candidate) {
    return true;
  }
  if (
    /^(?:收听提示|摘抄本|制作团队|关于我们|关于「.+」|关于.+|收听渠道|尾声|更新时间|本期内容|内容提要|内容摘要|节目简介|节目介绍|Shownotes)$/iu.test(
      candidate,
    )
  ) {
    return true;
  }
  return /^(?:制作|剪辑|监制|收听|关于|注|来自听众|本期内容|内容|简介|介绍)/u.test(candidate);
}

function looksLikeTranscriptFragmentParticipant(input) {
  const candidate = normalizeParticipantCandidate(input);
  if (!candidate) {
    return true;
  }
  if (/^(?:对吗|对吧|是吗|是吧|对呀|对啊|是呀|是啊|好的|好吧)$/u.test(candidate)) {
    return true;
  }
  if (/^(?:举个例子|打个比方|差不多是|比如说|比如|怎么说呢|总的来说|换句话说)$/u.test(candidate)) {
    return true;
  }
  if (candidate.length > 4 && /^[\u4e00-\u9fa5·]+$/u.test(candidate)) {
    return true;
  }
  return /(?:我是|我叫|大家好|欢迎来到|有话说|先看|看了|最近|然后|这个|那个|节目|播客|电影|片子|推荐|介绍一下|展开说一下|说一下|聊一下|自己看|本期|今天)/u.test(
    candidate,
  );
}

function isParticipantNoiseCandidate(input) {
  return /(?:主持|主播|制作|监制|平台|节目|播客|简介|介绍|shownotes|作者|研究员|创始人|编辑|记者|演员|导演|音乐人|学者|机构|出品|联合)/iu.test(
    String(input || ""),
  );
}

function isGenericParticipantLabelValue(input) {
  return /^(?:speaker\s*\d+|发言人\s*\d+|host|guest|主持人|主播|嘉宾|另一位|大家|我们)$/iu.test(cleanLine(input, 40));
}

function isLikelyParticipantName(input) {
  const candidate = normalizeParticipantCandidate(input);
  if (
    !candidate ||
    isParticipantNoiseCandidate(candidate) ||
    isGenericParticipantLabelValue(candidate) ||
    looksLikeTranscriptFragmentParticipant(candidate)
  ) {
    return false;
  }
  if (/^[\u4e00-\u9fa5·]{2,4}$/u.test(candidate)) {
    return true;
  }
  if (/^[A-Za-z][A-Za-z.'-]{1,20}(?:\s+[A-Za-z][A-Za-z.'-]{1,20}){0,2}$/.test(candidate)) {
    return true;
  }
  return false;
}

function looksLikeSourceBackedParticipantDisplayName(input) {
  const candidate = normalizeParticipantCandidate(input);
  if (
    !candidate ||
    isGenericParticipantLabelValue(candidate) ||
    looksLikeTranscriptFragmentParticipant(candidate)
  ) {
    return false;
  }
  if (/[：:]/u.test(candidate)) {
    return false;
  }
  if (candidate.includes("@")) {
    return /^[A-Za-z0-9_.@\-·\u4e00-\u9fa5]{2,24}$/u.test(candidate);
  }
  if (/^(?=.*[\u4e00-\u9fa5])(?=.*[A-Za-z])[A-Za-z0-9_.\-·\u4e00-\u9fa5]{2,24}$/u.test(candidate)) {
    return true;
  }
  if (/[\u4e00-\u9fa5·]{2,4}$/u.test(candidate) && candidate.length <= 24) {
    return true;
  }
  return isLikelyParticipantName(candidate);
}

function parseParticipantNamesFromValue(input) {
  const value = cleanLine(input, 160);
  if (!value) {
    return [];
  }
  return value
    .split(/[、，,\/／&＆]|(?:\s+和\s+)|(?:\s+and\s+)/iu)
    .map((item) => normalizeParticipantCandidate(item))
    .filter((item) => isLikelyParticipantName(item))
    .slice(0, 6);
}

function parseParticipantDisplayNamesFromSourceValue(input) {
  const value = cleanLine(input, 160);
  if (!value) {
    return [];
  }
  const trimmedValue = normalizeParticipantCandidate(value);
  if (!/[、，,\/／&＆]/u.test(trimmedValue) && !/\s/u.test(trimmedValue) && looksLikeSourceBackedParticipantDisplayName(trimmedValue)) {
    return [trimmedValue];
  }
  const colonMatch = value.match(/^([\u4e00-\u9fa5·A-Za-z.'-]{1,12})\s*[：:]/u);
  if (colonMatch?.[1]) {
    const candidate = normalizeParticipantCandidate(colonMatch[1]);
    if (looksLikeSourceBackedParticipantDisplayName(candidate)) {
      return [candidate];
    }
  }
  const slashParts = value
    .split(/[、/／&＆]|(?:\s+和\s+)|(?:\s+and\s+)/iu)
    .map((item) => normalizeParticipantCandidate(item))
    .filter(Boolean);
  if (slashParts.length > 1) {
    return dedupeParticipantNames(
      slashParts.filter((item) => looksLikeSourceBackedParticipantDisplayName(item)),
      { sourceBacked: true },
    ).slice(0, 6);
  }
  const commaParts = value
    .split(/[，,]/u)
    .map((item) => normalizeParticipantCandidate(item))
    .filter(Boolean);
  if (commaParts.length > 1 && commaParts.every((item) => looksLikeSourceBackedParticipantDisplayName(item))) {
    return dedupeParticipantNames(commaParts, { sourceBacked: true }).slice(0, 6);
  }
  const spaceParts = value
    .split(/\s+/u)
    .map((item) => normalizeParticipantCandidate(item))
    .filter(Boolean);
  if (spaceParts.length > 1 && spaceParts.length <= 6) {
    const filteredSpaceParts = spaceParts.filter((item) => !item.startsWith("@"));
    const candidates = filteredSpaceParts.length ? filteredSpaceParts : spaceParts;
    if (candidates.every((item) => looksLikeSourceBackedParticipantDisplayName(item))) {
      return dedupeParticipantNames(candidates, { sourceBacked: true }).slice(0, 6);
    }
  }
  const firstChunk = normalizeParticipantCandidate(value.split(/[，,、/／&＆｜|；;]/u)[0] || value);
  return looksLikeSourceBackedParticipantDisplayName(firstChunk) ? [firstChunk] : [];
}

function extractParticipantValuesFromSourceTitle(sourceTitle) {
  const titleLine = cleanLine(sourceTitle, 180);
  if (!titleLine) {
    return [];
  }
  const values = [];
  const titleHead = cleanLine(titleLine.split(/[：:]/u)[0] || titleLine, 120);
  for (const match of titleLine.matchAll(/(?:^|[|｜])\s*(?:本期主播|主播|主持人|嘉宾|本期嘉宾|host|hosts?|guest|guests?)\s*[:：]\s*([^|｜]+)/giu)) {
    if (match?.[1]) {
      values.push(cleanLine(match[1], 120));
    }
  }
  const conversationMatch = titleLine.match(/(?:对谈|with)\s*([A-Za-z\u4e00-\u9fa5·、，,\/&＆\s]{1,40})/iu);
  if (conversationMatch?.[1]) {
    values.push(cleanLine(conversationMatch[1], 120));
  }
  const pairMatch = titleHead.match(/(?:^|[\s|｜])([A-Za-z\u4e00-\u9fa5·]{1,16})\s*(?:对话|对谈)\s*([A-Za-z\u4e00-\u9fa5·]{1,16})(?=$|[\s|｜])/iu);
  if (pairMatch?.[1] && pairMatch?.[2]) {
    values.push(cleanLine(pairMatch[1], 32));
    values.push(cleanLine(pairMatch[2], 32));
  }
  return values;
}

function buildOpeningShownotesSlice(shownotesText = "") {
  const lines = cleanBlockText(shownotesText)
    .split("\n")
    .map((item) => cleanShownotesParticipantLine(item))
    .filter(Boolean)
    .slice(0, 8);
  return lines.join("\n").slice(0, 800);
}

function extractOpeningParticipantValuesFromShownotes(shownotesText = "") {
  const openingText = buildOpeningShownotesSlice(shownotesText);
  if (!openingText) {
    return [];
  }
  const values = [];
  for (const match of openingText.matchAll(/(?:^|\n|[，,。.!！？?]\s*)(?:[^：:\n]{1,24}[：:])?\s*(?:大家好[\s，,。.!！？?]*)?我是\s*([A-Za-z][A-Za-z.'-]{0,20}(?:\s+[A-Za-z][A-Za-z.'-]{0,20}){0,2}|[\u4e00-\u9fa5·]{1,8})(?=$|[\s，,。.!！？?])/gu)) {
    if (match?.[1]) {
      values.push(cleanLine(match[1], 32));
    }
  }
  for (const match of openingText.matchAll(/(?:这期节目|这期播客|本期节目|这一期节目|这期)\s*(?:是)?我和\s*([A-Za-z][A-Za-z.'-]{0,20}(?:\s+[A-Za-z][A-Za-z.'-]{0,20}){0,2}|[\u4e00-\u9fa5·]{1,8}?)(?=\s*的?\s*(?:一期)?(?:对谈|对话))/gu)) {
    if (match?.[1]) {
      values.push(cleanLine(match[1], 32));
    }
  }
  return values;
}

function extractParticipantValuesFromShownotes(shownotesText, { includeOpening = true } = {}) {
  const lines = cleanBlockText(shownotesText)
    .split("\n")
    .map((item) => cleanShownotesParticipantLine(item))
    .filter(Boolean);
  const labelPattern = "(?:本期人物|本期主播|主播|主持人|嘉宾|本期嘉宾|host|hosts?|guest|guests?)";
  const compositeLabelPattern = `${labelPattern}(?:\\s*[&和与及/、]\\s*${labelPattern})*`;
  const labelOnlyPattern = new RegExp(`^${compositeLabelPattern}\\s*[:：]?\\s*$`, "iu");
  const values = [];
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const match = line.match(new RegExp(`^${compositeLabelPattern}\\s*[:：]\\s*(.+)$`, "iu"));
    if (match?.[1]) {
      values.push(cleanLine(match[1], 120));
      continue;
    }
    const spaceMatch = line.match(new RegExp(`^${compositeLabelPattern}\\s+(.+)$`, "iu"));
    if (spaceMatch?.[1]) {
      values.push(cleanLine(spaceMatch[1], 120));
      continue;
    }
    if (labelOnlyPattern.test(line)) {
      for (let offset = 1; offset <= 6 && index + offset < lines.length; offset += 1) {
        const nextLine = cleanShownotesParticipantLine(lines[index + offset] || "");
        if (!nextLine || labelOnlyPattern.test(nextLine) || looksLikeShownotesSectionHeading(nextLine)) {
          break;
        }
        const parsedNames = parseParticipantDisplayNamesFromSourceValue(nextLine);
        if (!parsedNames.length) {
          break;
        }
        values.push(cleanLine(nextLine, 120));
      }
    }
  }
  if (includeOpening) {
    values.push(...extractOpeningParticipantValuesFromShownotes(shownotesText));
  }
  return values;
}

function extractRoleParticipantNamesFromShownotes(shownotesText) {
  const lines = cleanBlockText(shownotesText)
    .split("\n")
    .map((item) => cleanShownotesParticipantLine(item))
    .filter(Boolean);
  const hostValues = [];
  const guestValues = [];
  const hostPattern = /^(?:本期主播|主播|主持人|host|hosts?)/iu;
  const guestPattern = /^(?:本期嘉宾|嘉宾|guest|guests?)/iu;
  const hostLabelOnlyPattern = /^(?:本期主播|主播|主持人|host|hosts?)\s*[:：]?\s*$/iu;
  const guestLabelOnlyPattern = /^(?:本期嘉宾|嘉宾|guest|guests?)\s*[:：]?\s*$/iu;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const hostMatch = line.match(/^(?:本期主播|主播|主持人|host|hosts?)\s*[:：\s]+\s*(.+)$/iu);
    if (hostMatch?.[1]) {
      hostValues.push(hostMatch[1]);
    } else if (hostLabelOnlyPattern.test(line)) {
      for (let offset = 1; offset <= 6 && index + offset < lines.length; offset += 1) {
        const nextLine = cleanShownotesParticipantLine(lines[index + offset] || "");
        if (!nextLine || hostPattern.test(nextLine) || guestPattern.test(nextLine) || looksLikeShownotesSectionHeading(nextLine)) {
          break;
        }
        const parsedNames = parseParticipantDisplayNamesFromSourceValue(nextLine);
        if (!parsedNames.length) {
          break;
        }
        hostValues.push(nextLine);
      }
    }
    const guestMatch = line.match(/^(?:本期嘉宾|嘉宾|guest|guests?)\s*[:：\s]+\s*(.+)$/iu);
    if (guestMatch?.[1]) {
      guestValues.push(guestMatch[1]);
    } else if (guestLabelOnlyPattern.test(line)) {
      for (let offset = 1; offset <= 6 && index + offset < lines.length; offset += 1) {
        const nextLine = cleanShownotesParticipantLine(lines[index + offset] || "");
        if (!nextLine || hostPattern.test(nextLine) || guestPattern.test(nextLine) || looksLikeShownotesSectionHeading(nextLine)) {
          break;
        }
        const parsedNames = parseParticipantDisplayNamesFromSourceValue(nextLine);
        if (!parsedNames.length) {
          break;
        }
        guestValues.push(nextLine);
      }
    }
  }
  return {
    host: dedupeParticipantNames(
      hostValues.flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
      { sourceBacked: true },
    ),
    guest: dedupeParticipantNames(
      guestValues.flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
      { sourceBacked: true },
    ),
  };
}

function extractExplicitParticipantNames({ titleCandidates = {}, sourceImport = null } = {}) {
  return dedupeParticipantNames([
    ...Object.values(titleCandidates || {})
      .flatMap((value) => extractParticipantValuesFromSourceTitle(value))
      .flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
    ...extractParticipantValuesFromSourceTitle(sourceImport?.sourceTitle)
      .flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
    ...extractParticipantValuesFromShownotes(sourceImport?.shownotesText)
      .flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
  ], { sourceBacked: true });
}

function buildSourceBackedTitleCandidates({ titleCandidates = {}, sourceImport = null } = {}) {
  return {
    userTitle: titleCandidates?.userTitle || "",
    sourceTitle: titleCandidates?.sourceTitle || sourceImport?.sourceTitle || "",
    trustedTitle: sourceImport?.trustedTitle || sourceImport?.trusted_title || "",
  };
}

function extractParticipantNamesFromShownotesOnly(shownotesText = "", { includeOpening = true } = {}) {
  return dedupeParticipantNames(
    extractParticipantValuesFromShownotes(shownotesText, { includeOpening })
      .flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
    { sourceBacked: true },
  );
}

function extractExplicitParticipantNamesFromShownotesOnly(shownotesText = "") {
  return extractParticipantNamesFromShownotesOnly(shownotesText, { includeOpening: false });
}

function dedupeParticipantNames(names, { sourceBacked = false } = {}) {
  const seen = new Set();
  const output = [];
  for (const item of names || []) {
    const candidate = normalizeParticipantCandidate(item);
    const normalized = normalizeSpeakerLabel(candidate);
    const isDisplayable = sourceBacked
      ? looksLikeSourceBackedParticipantDisplayName(candidate)
      : isLikelyParticipantName(candidate);
    if (!candidate || !normalized || seen.has(normalized) || !isDisplayable) {
      continue;
    }
    seen.add(normalized);
    output.push(candidate);
  }
  return output;
}

function buildSectionMatchText(section) {
  const parts = [
    cleanLine(section?.heading, 120),
    cleanLine(section?.gist, 180),
    cleanLine(section?.intro, 800),
    cleanLine(section?.conceptNote, 800),
    ...(section?.claims || []).map((item) => cleanLine(item, 240)),
    ...(section?.why || []).map((item) => cleanLine(item, 240)),
    ...(section?.butAlso || []).map((item) => cleanLine(item, 240)),
    ...(section?.evidence || []).map((item) => cleanLine(formatSpeakerText(item), 320)),
    ...(section?.quotes || []).map((item) => cleanLine(formatSpeakerText(item), 320)),
    cleanLine(section?.body, 1200),
  ].filter(Boolean);
  return parts.join(" ");
}

function buildDialogueWindowMatchText(window) {
  if (!window) {
    return "";
  }
  const turns = (window.cleaned_turns || window.turns || []).map((turn) => formatSpeakerText(turn)).filter(Boolean);
  const parts = [
    cleanLine(window.preview, 400),
    cleanLine(turns.join(" "), 1200),
  ].filter(Boolean);
  return parts.join(" ");
}

function extractDialogueMatchTokens(text) {
  const tokens = new Set();
  const cjkMatches = String(text || "").match(/[\u4e00-\u9fa5·]{2,}/g) || [];
  for (const match of cjkMatches) {
    tokens.add(match);
    if (tokens.size >= DIALOGUE_FLOOR_MAX_TOKENS) {
      break;
    }
  }
  if (tokens.size < DIALOGUE_FLOOR_MAX_TOKENS) {
    const latinMatches = String(text || "").match(/[A-Za-z]{3,}/g) || [];
    for (const match of latinMatches) {
      tokens.add(match.toLowerCase());
      if (tokens.size >= DIALOGUE_FLOOR_MAX_TOKENS) {
        break;
      }
    }
  }
  return [...tokens];
}

function scoreDialogueWindowMatch(tokens, windowText, windowScore = 0) {
  if (!windowText) {
    return -1;
  }
  const normalizedWindow = windowText.toLowerCase();
  if (!tokens.length) {
    return Math.max(0, windowScore || 0);
  }
  let hits = 0;
  for (const token of tokens) {
    const normalizedToken = token.toLowerCase();
    if (normalizedToken && normalizedWindow.includes(normalizedToken)) {
      hits += 1;
    }
  }
  if (!hits) {
    return -1;
  }
  return hits * 6 + (windowScore || 0);
}

function selectDialogueWindowIdsForSection(section, allWindows, usedWindowIds, maxItems = DIALOGUE_FLOOR_MAX_WINDOWS) {
  if (!section || !allWindows?.length) {
    return [];
  }
  const matchText = buildSectionMatchText(section);
  const tokens = extractDialogueMatchTokens(matchText);
  const scored = [];
  for (let index = 0; index < allWindows.length; index += 1) {
    const window = allWindows[index];
    const windowId = normalizeDialogueWindowId(window?.window_id);
    if (!windowId || usedWindowIds?.has(windowId)) {
      continue;
    }
    const windowText = buildDialogueWindowMatchText(window);
    const score = scoreDialogueWindowMatch(tokens, windowText, window?.score || 0);
    if (score < 0) {
      continue;
    }
    scored.push({ windowId, score, order: index });
  }
  scored.sort((left, right) => right.score - left.score || left.order - right.order);
  return scored.slice(0, Math.max(1, maxItems)).map((item) => item.windowId);
}

function scoreParticipantDisplayCandidate(entry = {}) {
  const evidence = entry?.evidence || {};
  const titleBoost = Number(evidence?.title_hits || 0) > 0 ? 100 : 0;
  const labelScore = Math.min(Number(evidence?.speaker_label_hits || 0), 6) * 3;
  const turnScore = Math.min(Number(evidence?.turn_count || 0), 10) * 2;
  const confidenceScore = Math.round(Number(entry?.confidence || 0) * 10);
  return titleBoost + labelScore + turnScore + confidenceScore;
}

function extractDisplayableParticipantNamesFromSpeakerRegistry(normalizedTranscript = null, explicitNames = []) {
  const explicitSet = new Set((explicitNames || []).map((name) => normalizeSpeakerLabel(name)).filter(Boolean));
  const candidates = [];
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const name = cleanLine(entry?.canonical_name, 24);
    if (!name || isGenericSpeakerLabelValue(name) || isGenericParticipantLabelValue(name)) {
      continue;
    }
    const displayable = looksLikeSourceBackedParticipantDisplayName(name) || isLikelyParticipantName(name);
    if (!displayable) {
      continue;
    }
    const normalized = normalizeSpeakerLabel(name);
    if (!normalized) {
      continue;
    }
    const evidence = entry?.evidence || {};
    const confidence = Number(entry?.confidence || 0);
    const hasStrongEvidence =
      confidence >= PARTICIPANT_DISPLAY_MIN_CONFIDENCE &&
      (Number(evidence?.title_hits || 0) > 0 ||
        Number(evidence?.speaker_label_hits || 0) >= PARTICIPANT_DISPLAY_MIN_LABEL_HITS ||
        Number(evidence?.turn_count || 0) >= PARTICIPANT_DISPLAY_MIN_TURNS);
    if (!explicitSet.has(normalized) && !hasStrongEvidence) {
      continue;
    }
    candidates.push({
      name,
      score: scoreParticipantDisplayCandidate(entry),
    });
  }

  candidates.sort((left, right) =>
    right.score - left.score || left.name.localeCompare(right.name, "zh-Hans-CN"),
  );
  return dedupeParticipantNames(candidates.map((item) => item.name));
}

function buildOpeningTranscriptSlice(normalizedTranscript) {
  const segmentLines = (normalizedTranscript?.segments || [])
    .slice(0, 12)
    .map((segment) => {
      const speaker = cleanLine(segment?.speaker, 24);
      const text = cleanLine(segment?.text, 200);
      if (speaker && text) {
        return `${speaker}：${text}`;
      }
      return text || speaker || "";
    })
    .filter(Boolean);
  if (segmentLines.length) {
    return segmentLines.join("\n");
  }
  return String(normalizedTranscript?.plainText || "").slice(0, 1200);
}

function extractParticipantsFromTranscriptOpening(normalizedTranscript) {
  const openingText = buildOpeningTranscriptSlice(normalizedTranscript);
  if (!openingText) {
    return [];
  }
  const values = [];
  for (const match of openingText.matchAll(/(?:^|\n|[，,。.!！？?]\s*)(?:[^：:\n]{1,24}[：:])?\s*(?:大家好[\s，,。.!！？?]*)?我是\s*([A-Za-z][A-Za-z.'-]{0,20}(?:\s+[A-Za-z][A-Za-z.'-]{0,20}){0,2}|[\u4e00-\u9fa5·]{1,8})(?=$|[\s，,。.!！？?])/gu)) {
    if (match?.[1]) {
      values.push(match[1]);
    }
  }
  for (const match of openingText.matchAll(/(?:^|\n|[，,。.!！？?]\s*)(?:[^：:\n]{1,24}[：:])?\s*(?:大家好[\s，,。.!！？?]*)?我(?!是)\s*([A-Za-z][A-Za-z.'-]{1,20}|[\u4e00-\u9fa5·]{1,8})(?=$|[\s，,。.!！？?])/gu)) {
    if (match?.[1]) {
      values.push(match[1]);
    }
  }
  return dedupeParticipantNames(values.flatMap((value) => parseParticipantNamesFromValue(value)));
}

function countDistinctTranscriptSpeakerSlots(normalizedTranscript) {
  const slots = new Set();
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const slot = normalizeSpeakerLabel(entry?.speaker_slot || entry?.canonical_name);
    if (slot) {
      slots.add(slot);
    }
  }
  for (const segment of normalizedTranscript?.segments || []) {
    const slot = normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker);
    if (slot) {
      slots.add(slot);
    }
  }
  return slots.size;
}

function hasResidualGenericSpeakerSlot(normalizedTranscript) {
  return (normalizedTranscript?.speakerRegistry || []).some((entry) => isGenericSpeakerLabelValue(entry?.canonical_name));
}

function extractAddressedParticipantNamesFromTranscript(normalizedTranscript, existingNames = []) {
  if (!hasResidualGenericSpeakerSlot(normalizedTranscript)) {
    return [];
  }
  const sourceText = buildNormalizedTranscriptText(normalizedTranscript);
  if (!sourceText) {
    return [];
  }
  const existing = new Set((existingNames || []).map((name) => normalizeSpeakerLabel(name)).filter(Boolean));
  const candidateHits = new Map();
  const patterns = [
    /(?:^|[。！？!?]\s*|[，,]\s*)([A-Za-z\u4e00-\u9fa5·]{2,8})(?:耶|呀|啊)[，,]?(?:我们|你|那|这)/gu,
    /(?:还是|让|要不|就|那|请)?([A-Za-z\u4e00-\u9fa5·]{2,8})(?:先说|先来|先讲|来讲|来聊|怎么看|大举手|压轴|看的时候|你先)/gu,
  ];
  for (const pattern of patterns) {
    for (const match of sourceText.matchAll(pattern)) {
      const candidate = normalizeParticipantCandidate(match?.[1]);
      const normalized = normalizeSpeakerLabel(candidate);
      if (
        !candidate ||
        !normalized ||
        existing.has(normalized) ||
        !isLikelyParticipantName(candidate) ||
        isClearlyNonNameAliasCandidate(candidate)
      ) {
        continue;
      }
      candidateHits.set(candidate, (candidateHits.get(candidate) || 0) + 1);
    }
  }
  return [...candidateHits.entries()]
    .filter(([, hits]) => hits >= 2)
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0], "zh-Hans-CN"))
    .map(([name]) => name);
}

function collectParticipantNamesFromDialogueWindows(dialogueWindows) {
  const names = [];
  for (const window of dialogueWindows || []) {
    for (const turn of window?.turns || window?.cleaned_turns || []) {
      names.push(turn?.speaker);
    }
  }
  return names;
}

function buildSpeakerNameVariants(name) {
  const candidate = cleanLine(name, 24);
  if (!candidate) {
    return [];
  }
  const variants = new Set([candidate]);
  const atIndex = candidate.indexOf("@");
  if (atIndex > 0) {
    variants.add(candidate.slice(0, atIndex));
  }
  if (candidate.includes("·")) {
    variants.add(candidate.replace(/·+/g, ""));
  }
  return [...variants].filter(Boolean);
}

function countSelfIntroMentions(text, name) {
  if (!text || !name) {
    return 0;
  }
  const variants = buildSpeakerNameVariants(name);
  if (!variants.length) {
    return 0;
  }
  const patterns = variants.map(
    (variant) =>
      new RegExp(
        `(?:我是|我叫|叫我|大家好我是|可以叫我|我是来自)\\s*${escapeRegExp(variant)}(?=[，,。.!?？\\s]|$)`,
        "gu",
      ),
  );
  return patterns.reduce((count, pattern) => count + [...String(text || "").matchAll(pattern)].length, 0);
}

function detectHostCueHit(text) {
  return /(?:欢迎收听|欢迎来到|大家好|我是主持人|我是主播|主持人好|主播好)/u.test(String(text || ""));
}

function detectHostSlotFromTranscript(normalizedTranscript, unresolvedSlots = []) {
  if (!unresolvedSlots.length) {
    return "";
  }
  const slotTextIndex = buildSpeakerSlotTextIndex(normalizedTranscript);
  const hits = unresolvedSlots
    .map((slot) => ({
      slot,
      hit: detectHostCueHit(slotTextIndex.get(slot) || ""),
    }))
    .filter((entry) => entry.hit);
  if (hits.length === 1) {
    return hits[0].slot;
  }
  return "";
}

function buildSpeakerSlotTextIndex(normalizedTranscript, { maxChars = 12000, maxSegments = 140 } = {}) {
  const index = new Map();
  const counts = new Map();
  for (const segment of normalizedTranscript?.segments || []) {
    const slot = normalizeSpeakerLabel(segment?.speaker_slot || segment?.speaker);
    if (!slot) {
      continue;
    }
    const current = index.get(slot) || "";
    if (current.length >= maxChars) {
      continue;
    }
    const used = counts.get(slot) || 0;
    if (used >= maxSegments) {
      continue;
    }
    const text = cleanLine(segment?.text, 240);
    if (!text) {
      continue;
    }
    index.set(slot, current ? `${current} ${text}` : text);
    counts.set(slot, used + 1);
  }
  return index;
}

function computeSpeakerSlotEvidenceScores(normalizedTranscript, candidateNames = []) {
  const slotTextIndex = buildSpeakerSlotTextIndex(normalizedTranscript);
  const scores = new Map();
  for (const name of candidateNames || []) {
    const cleanedName = cleanLine(name, 24);
    if (!cleanedName) {
      continue;
    }
    const perSlot = new Map();
    for (const [slot, text] of slotTextIndex.entries()) {
      const selfIntro = countSelfIntroMentions(text || "", cleanedName);
      const strongMentions = countStrongSpeakerNameMentions(text || "", cleanedName);
      const score = selfIntro * 4 + strongMentions * 2;
      if (score > 0) {
        perSlot.set(slot, score);
      }
    }
    scores.set(cleanedName, perSlot);
  }
  return scores;
}

function buildConfidentSlotNameMap(normalizedTranscript, candidateNames = []) {
  const scores = computeSpeakerSlotEvidenceScores(normalizedTranscript, candidateNames);
  const entries = [];
  for (const [name, perSlot] of scores.entries()) {
    for (const [slot, score] of perSlot.entries()) {
      entries.push({ name, slot, score });
    }
  }
  entries.sort((left, right) => right.score - left.score);
  const assignedSlots = new Set();
  const assignedNames = new Set();
  const mapping = new Map();
  for (const entry of entries) {
    if (assignedSlots.has(entry.slot) || assignedNames.has(entry.name)) {
      continue;
    }
    if (entry.score < 2) {
      continue;
    }
    assignedSlots.add(entry.slot);
    assignedNames.add(entry.name);
    mapping.set(entry.slot, entry.name);
  }
  return mapping;
}

function hasCompleteShownotesParticipantList(shownotesText = "") {
  const roles = extractRoleParticipantNamesFromShownotes(shownotesText);
  return roles.host.length > 0 && roles.guest.length > 0;
}

function buildExactSourceAlignedNameSet({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const aligned = new Set();
  const candidates = dedupeParticipantNames(sourceParticipants, { sourceBacked: true });
  if (!candidates.length || !normalizedTranscript) {
    return aligned;
  }
  const sourceText = buildNormalizedTranscriptText(normalizedTranscript);
  const registryNames = new Set(
    (normalizedTranscript?.speakerRegistry || [])
      .flatMap((entry) => [entry?.canonical_name, ...(entry?.aliases || [])])
      .map((item) => normalizeSpeakerLabel(cleanLine(item, 24)))
      .filter(Boolean),
  );
  for (const name of candidates) {
    const cleaned = cleanLine(name, 24);
    const normalized = normalizeSpeakerLabel(cleaned);
    if (!cleaned || !normalized) {
      continue;
    }
    if (registryNames.has(normalized) || countLiteralOccurrences(sourceText, cleaned) > 0) {
      aligned.add(normalized);
    }
  }
  return aligned;
}

function buildUniqueSourceShortFormMap(sourceParticipants = []) {
  const counts = new Map();
  const shortToName = new Map();
  for (const name of dedupeParticipantNames(sourceParticipants, { sourceBacked: true })) {
    const key = extractCjkMatchKey(name);
    if (!key || key.length < 3) {
      continue;
    }
    for (let length = 2; length <= Math.min(4, key.length - 1); length += 1) {
      const shortForm = key.slice(-length);
      if (!shortForm || shortForm.length < 2) {
        continue;
      }
      counts.set(shortForm, (counts.get(shortForm) || 0) + 1);
      if (!shortToName.has(shortForm)) {
        shortToName.set(shortForm, name);
      }
    }
  }
  const output = new Map();
  for (const [shortForm, name] of shortToName.entries()) {
    if (counts.get(shortForm) === 1) {
      output.set(shortForm, name);
    }
  }
  return output;
}

function extractSourcePinyinKey(input) {
  const key = extractCjkMatchKey(input);
  if (!key || key.length < 2 || key.length > 4) {
    return "";
  }
  try {
    return cleanLine(convertToPinyin(key, "", true), 24);
  } catch (_error) {
    return "";
  }
}

function buildUniqueSourcePinyinMap(sourceParticipants = []) {
  const counts = new Map();
  const pinyinToName = new Map();
  for (const name of dedupeParticipantNames(sourceParticipants, { sourceBacked: true })) {
    const pinyinKey = extractSourcePinyinKey(name);
    if (!pinyinKey) {
      continue;
    }
    counts.set(pinyinKey, (counts.get(pinyinKey) || 0) + 1);
    if (!pinyinToName.has(pinyinKey)) {
      pinyinToName.set(pinyinKey, name);
    }
  }
  const output = new Map();
  for (const [pinyinKey, name] of pinyinToName.entries()) {
    if (counts.get(pinyinKey) === 1) {
      output.set(pinyinKey, name);
    }
  }
  return output;
}

function buildShortFormSourceAlignedNameSet({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const aligned = buildExactSourceAlignedNameSet({
    sourceParticipants,
    normalizedTranscript,
  });
  if (!normalizedTranscript) {
    return aligned;
  }
  if (SPEAKER_EXPERIMENT_SHORTFORM_MODE) {
    const shortFormMap = buildUniqueSourceShortFormMap(sourceParticipants);
    if (shortFormMap.size) {
      const observed = new Set(
        (normalizedTranscript?.speakerRegistry || [])
          .flatMap((entry) => [entry?.canonical_name, ...(entry?.aliases || [])])
          .map((item) => cleanLine(item, 24))
          .filter(Boolean),
      );
      for (const shortForm of shortFormMap.keys()) {
        if (!observed.has(shortForm)) {
          continue;
        }
        const sourceName = shortFormMap.get(shortForm);
        const normalized = normalizeSpeakerLabel(sourceName);
        if (normalized) {
          aligned.add(normalized);
        }
      }
    }
  }
  if (SPEAKER_EXPERIMENT_PINYIN_MODE) {
    const pinyinMap = buildUniqueSourcePinyinMap(sourceParticipants);
    if (pinyinMap.size) {
      const observedPinyin = new Set(
        (normalizedTranscript?.speakerRegistry || [])
          .flatMap((entry) => [entry?.canonical_name, ...(entry?.aliases || [])])
          .map((item) => extractSourcePinyinKey(item))
          .filter(Boolean),
      );
      for (const pinyinKey of pinyinMap.keys()) {
        if (!observedPinyin.has(pinyinKey)) {
          continue;
        }
        const sourceName = pinyinMap.get(pinyinKey);
        const normalized = normalizeSpeakerLabel(sourceName);
        if (normalized) {
          aligned.add(normalized);
        }
      }
    }
  }
  return aligned;
}

function buildBaselineShortFormSlotOverrides({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const mapping = new Map();
  if (!SPEAKER_BASELINE_MODE || !SPEAKER_EXPERIMENT_SHORTFORM_MODE || !normalizedTranscript) {
    return mapping;
  }
  const shortFormMap = buildUniqueSourceShortFormMap(sourceParticipants);
  if (!shortFormMap.size) {
    return mapping;
  }
  const usedNames = new Set();
  const entries = (normalizedTranscript?.speakerRegistry || [])
    .map((entry) => ({
      slot: cleanLine(entry?.speaker_slot, 24),
      canonical: cleanLine(entry?.canonical_name, 24),
      aliases: (entry?.aliases || []).map((item) => cleanLine(item, 24)).filter(Boolean),
      turns: Number(entry?.evidence?.turn_count || 0),
    }))
    .filter((entry) => entry.slot && entry.canonical)
    .sort((left, right) => right.turns - left.turns);
  for (const entry of entries) {
    const candidates = [entry.canonical, ...entry.aliases];
    for (const candidate of candidates) {
      const sourceName = shortFormMap.get(candidate);
      if (!sourceName) {
        continue;
      }
      const normalizedSource = normalizeSpeakerLabel(sourceName);
      if (!normalizedSource || usedNames.has(normalizedSource)) {
        continue;
      }
      mapping.set(entry.slot, sourceName);
      usedNames.add(normalizedSource);
      break;
    }
  }
  return mapping;
}

function buildBaselinePinyinSlotOverrides({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const mapping = new Map();
  if (!SPEAKER_BASELINE_MODE || !SPEAKER_EXPERIMENT_PINYIN_MODE || !normalizedTranscript) {
    return mapping;
  }
  const pinyinMap = buildUniqueSourcePinyinMap(sourceParticipants);
  if (!pinyinMap.size) {
    return mapping;
  }
  const usedNames = new Set();
  const entries = (normalizedTranscript?.speakerRegistry || [])
    .map((entry) => ({
      slot: cleanLine(entry?.speaker_slot, 24),
      canonical: cleanLine(entry?.canonical_name, 24),
      aliases: (entry?.aliases || []).map((item) => cleanLine(item, 24)).filter(Boolean),
      turns: Number(entry?.evidence?.turn_count || 0),
    }))
    .filter((entry) => entry.slot && entry.canonical)
    .sort((left, right) => right.turns - left.turns);
  for (const entry of entries) {
    const candidates = [entry.canonical, ...entry.aliases];
    for (const candidate of candidates) {
      const sourceName = pinyinMap.get(extractSourcePinyinKey(candidate));
      if (!sourceName) {
        continue;
      }
      const normalizedSource = normalizeSpeakerLabel(sourceName);
      if (!normalizedSource || usedNames.has(normalizedSource)) {
        continue;
      }
      mapping.set(entry.slot, sourceName);
      usedNames.add(normalizedSource);
      break;
    }
  }
  return mapping;
}

function buildCanonicalSpeakerSlotMap(normalizedTranscript) {
  const mapping = new Map();
  const bestTurns = new Map();
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const slot = cleanLine(entry?.speaker_slot, 24);
    const canonical = normalizeSpeakerLabel(cleanLine(entry?.canonical_name, 24));
    if (!slot || !canonical) {
      continue;
    }
    const turns = Number(entry?.evidence?.turn_count || 0);
    const currentBest = bestTurns.get(canonical) ?? -1;
    if (turns > currentBest) {
      bestTurns.set(canonical, turns);
      mapping.set(canonical, slot);
    }
  }
  return mapping;
}

function buildAlignedSourceParticipantNameSet({
  sourceParticipants = [],
  normalizedTranscript = null,
  shownotesText = "",
} = {}) {
  if (SPEAKER_BASELINE_MODE) {
    return buildShortFormSourceAlignedNameSet({
      sourceParticipants,
      normalizedTranscript,
    });
  }
  const aligned = new Set();
  const candidates = dedupeParticipantNames(sourceParticipants, { sourceBacked: true });
  if (!candidates.length || !normalizedTranscript) {
    return aligned;
  }
  const candidateSet = new Set(candidates.map((name) => normalizeSpeakerLabel(name)).filter(Boolean));
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const canonical = normalizeSpeakerLabel(cleanLine(entry?.canonical_name, 24));
    if (!canonical || !candidateSet.has(canonical)) {
      continue;
    }
    const turns = Number(entry?.evidence?.turn_count || 0);
    if (turns > 0) {
      aligned.add(canonical);
    }
  }
  const slotMap = buildConfidentSlotNameMap(normalizedTranscript, candidates);
  for (const name of slotMap.values()) {
    const normalized = normalizeSpeakerLabel(name);
    if (normalized) {
      aligned.add(normalized);
    }
  }
  const nearOverrides = inferNearSpellingSlotOverrides({
    sourceParticipants: candidates,
    normalizedTranscript,
    shownotesText,
  });
  for (const name of nearOverrides.values()) {
    const normalized = normalizeSpeakerLabel(name);
    if (normalized) {
      aligned.add(normalized);
    }
  }
  const mergeOverrides = inferSpeakerMergeSlotOverrides({
    normalizedTranscript,
    confirmedParticipants: candidates,
    shownotesText,
  });
  for (const name of mergeOverrides.values()) {
    const normalized = normalizeSpeakerLabel(name);
    if (normalized) {
      aligned.add(normalized);
    }
  }
  return aligned;
}

function looksLikeTranscriptValidFallbackSpeakerName(input) {
  const candidate = normalizeParticipantCandidate(input);
  if (
    !candidate ||
    isParticipantNoiseCandidate(candidate) ||
    isGenericParticipantLabelValue(candidate) ||
    isGenericSpeakerLabelValue(candidate) ||
    looksLikeTranscriptFragmentParticipant(candidate)
  ) {
    return false;
  }
  if (/^[\u4e00-\u9fa5·]{2,3}$/u.test(candidate)) {
    if (/^([我你他她它这那谁啥您咱俺])\1{1,2}$/u.test(candidate)) {
      return false;
    }
    if (/^(?:我|你|他|她|它|这|那|谁|啥|您|咱|俺)/u.test(candidate)) {
      return false;
    }
    return true;
  }
  if (/^[A-Za-z][A-Za-z.'-]{1,20}(?:\s+[A-Za-z][A-Za-z.'-]{1,20}){0,2}$/.test(candidate)) {
    return true;
  }
  return /^[\u4e00-\u9fa5·]{1,4}[A-Za-z][A-Za-z.'-]{1,20}$/u.test(candidate);
}

function buildTranscriptFallbackSpeakerNameSet(normalizedTranscript, allowedNames = new Set()) {
  const fallbackNames = new Set();
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const canonical = cleanLine(entry?.canonical_name, 24);
    const normalized = normalizeSpeakerLabel(canonical);
    if (!canonical || !normalized || allowedNames.has(normalized)) {
      continue;
    }
    if (!looksLikeTranscriptValidFallbackSpeakerName(canonical)) {
      continue;
    }
    const evidence = entry?.evidence || {};
    const turns = Number(evidence?.turn_count || 0);
    const labelHits = Number(evidence?.speaker_label_hits || 0);
    if (turns < PARTICIPANT_DISPLAY_MIN_TURNS || labelHits < 1) {
      continue;
    }
    fallbackNames.add(normalized);
  }
  return fallbackNames;
}

function buildAllowedSpeakerNameSetWithOverrides(allowedNames = new Set(), slotNameOverrides = new Map()) {
  const output = new Set(allowedNames || []);
  for (const name of slotNameOverrides?.values?.() || []) {
    const speaker = cleanLine(name, 24);
    const normalized = normalizeSpeakerLabel(speaker);
    if (
      !speaker ||
      !normalized ||
      isGenericSpeakerLabelValue(speaker) ||
      isGenericParticipantLabelValue(speaker)
    ) {
      continue;
    }
    output.add(normalized);
  }
  return output;
}

function formatGenericSpeakerLabelForExport(input) {
  const speaker = cleanLine(input, 24);
  const match = speaker.match(/^speaker\s*(\d+)$/i);
  if (match) {
    return `发言人${match[1]}`;
  }
  return speaker;
}

function resolveSpeakerDisplayName(
  rawSpeaker,
  {
    allowedNames = new Set(),
    transcriptFallbackNames = new Set(),
    slotFallbackMap = new Map(),
    slotNameOverrides = new Map(),
  } = {},
) {
  const speaker = cleanLine(rawSpeaker, 24);
  if (!speaker) {
    return "";
  }
  const normalized = normalizeSpeakerLabel(speaker);
  const overrideName = slotNameOverrides.get(normalized) || slotNameOverrides.get(speaker);
  if (overrideName) {
    return overrideName;
  }
  if (isGenericSpeakerLabelValue(speaker)) {
    return formatGenericSpeakerLabelForExport(speaker);
  }
  if (!normalized) {
    return speaker;
  }
  if (allowedNames.has(normalized) || transcriptFallbackNames.has(normalized)) {
    return speaker;
  }
  const fallbackSlot = slotFallbackMap.get(normalized);
  if (fallbackSlot) {
    return formatGenericSpeakerLabelForExport(fallbackSlot);
  }
  return "发言人";
}

function remapSpeakerLabelsInDialogueText(text, resolveSpeaker) {
  if (!text) {
    return text;
  }
  return String(text).replace(
    /(^|[\s\r\n\t"'“”‘’（(【\[])([A-Za-z0-9_.@\-·\u4e00-\u9fa5]{1,24})(?=[:：])/g,
    (match, prefix, label) => `${prefix}${resolveSpeaker(label) || label}`,
  );
}

function applySpeakerDisplayPolicyToDraft(
  bookletDraft,
  {
    allowedNames = new Set(),
    transcriptFallbackNames = new Set(),
    slotFallbackMap = new Map(),
    slotNameOverrides = new Map(),
  } = {},
) {
  if (!bookletDraft) {
    return bookletDraft;
  }
  const resolveSpeaker = (speaker) =>
    resolveSpeakerDisplayName(speaker, { allowedNames, transcriptFallbackNames, slotFallbackMap, slotNameOverrides });
  return {
    ...bookletDraft,
    sections: (bookletDraft.sections || []).map((section) => ({
      ...section,
      quotes: (section.quotes || []).map((entry) => {
        if (!entry || typeof entry !== "object") {
          return entry;
        }
        if (entry.speaker) {
          return { ...entry, speaker: resolveSpeaker(entry.speaker) };
        }
        return entry;
      }),
      dialogue: (section.dialogue || []).map((entry) => {
        if (!entry) {
          return entry;
        }
        if (typeof entry === "string") {
          return remapSpeakerLabelsInDialogueText(entry, resolveSpeaker);
        }
        if (entry.speaker) {
          return { ...entry, speaker: resolveSpeaker(entry.speaker) };
        }
        if (entry.text) {
          return { ...entry, text: remapSpeakerLabelsInDialogueText(entry.text, resolveSpeaker) };
        }
        return entry;
      }),
      dialogue_windows: (section.dialogue_windows || []).map((window) => ({
        ...window,
        turns: (window?.turns || []).map((turn) => ({
          ...turn,
          ...(turn?.speaker ? { speaker: resolveSpeaker(turn.speaker) } : {}),
        })),
        ...(window?.preview
          ? { preview: remapSpeakerLabelsInDialogueText(window.preview, resolveSpeaker) }
          : {}),
      })),
    })),
  };
}

function buildBaselineSingleSpeakerSlotOverrides({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const registryEntries = normalizedTranscript?.speakerRegistry || [];
  const slots = [...new Set(registryEntries.map((entry) => cleanLine(entry?.speaker_slot, 24)).filter(Boolean))];
  const sourceNames = dedupeParticipantNames(sourceParticipants, { sourceBacked: true });
  if (slots.length !== 1 || sourceNames.length !== 1) {
    return new Map();
  }
  return new Map([[slots[0], sourceNames[0]]]);
}

function isSourceNameRepresentedByNamedSpeaker(sourceName, normalizedTranscript = null) {
  const source = cleanLine(sourceName, 24);
  const normalizedSource = normalizeSpeakerLabel(source);
  const sourceKey = extractCjkMatchKey(source);
  if (!source || !normalizedSource || !normalizedTranscript) {
    return false;
  }
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const candidates = [entry?.canonical_name, ...(entry?.aliases || [])]
      .map((item) => cleanLine(item, 24))
      .filter(Boolean);
    for (const candidate of candidates) {
      if (isGenericSpeakerLabelValue(candidate) || isGenericParticipantLabelValue(candidate)) {
        continue;
      }
      const normalizedCandidate = normalizeSpeakerLabel(candidate);
      if (normalizedCandidate === normalizedSource) {
        return true;
      }
      const candidateKey = extractCjkMatchKey(candidate);
      if (
        sourceKey &&
        candidateKey &&
        sourceKey.length >= 2 &&
        (candidateKey === sourceKey || candidateKey.endsWith(sourceKey) || sourceKey.endsWith(candidateKey))
      ) {
        return true;
      }
    }
  }
  return false;
}

function buildBaselineResidualSourceSlotOverrides({
  sourceParticipants = [],
  normalizedTranscript = null,
} = {}) {
  const sourceNames = dedupeParticipantNames(sourceParticipants, { sourceBacked: true });
  if (!SPEAKER_BASELINE_MODE || !normalizedTranscript || sourceNames.length < 2) {
    return new Map();
  }
  const slotEntries = (normalizedTranscript?.speakerRegistry || [])
    .map((entry) => ({
      slot: cleanLine(entry?.speaker_slot, 24),
      canonical: cleanLine(entry?.canonical_name, 24),
    }))
    .filter((entry) => entry.slot);
  const genericSlots = slotEntries.filter((entry) => isGenericSpeakerLabelValue(entry.canonical || entry.slot));
  if (genericSlots.length !== 1 || slotEntries.length !== sourceNames.length) {
    return new Map();
  }
  const resolvedSourceNames = sourceNames.filter((name) => isSourceNameRepresentedByNamedSpeaker(name, normalizedTranscript));
  const unresolvedSourceNames = sourceNames.filter((name) => !resolvedSourceNames.includes(name));
  if (resolvedSourceNames.length < 1 || unresolvedSourceNames.length !== 1) {
    return new Map();
  }
  return new Map([[genericSlots[0].slot, unresolvedSourceNames[0]]]);
}

export function previewSpeakerDisplayDraftForExport({
  bookletDraft = null,
  normalizedTranscript = null,
  sourceImport = {},
  titleCandidates = {},
} = {}) {
  const sourceParticipants = extractExplicitParticipantNames({
    titleCandidates,
    sourceImport,
  });
  const allowedNames = buildAlignedSourceParticipantNameSet({
    sourceParticipants,
    normalizedTranscript,
    shownotesText: sourceImport?.shownotesText || "",
  });
  const transcriptFallbackNames = buildTranscriptFallbackSpeakerNameSet(
    normalizedTranscript,
    allowedNames,
  );
  const slotFallbackMap = buildCanonicalSpeakerSlotMap(normalizedTranscript);
  const singleSpeakerOverrides = buildBaselineSingleSpeakerSlotOverrides({
    sourceParticipants,
    normalizedTranscript,
  });
  const residualSourceOverrides = buildBaselineResidualSourceSlotOverrides({
    sourceParticipants,
    normalizedTranscript,
  });
  const mergeOverrides = inferSpeakerMergeSlotOverrides({
    normalizedTranscript,
    confirmedParticipants: [],
    shownotesText: sourceImport?.shownotesText || "",
  });
  const slotNameOverrides = new Map([
    ...singleSpeakerOverrides.entries(),
    ...residualSourceOverrides.entries(),
    ...mergeOverrides.entries(),
  ]);
  const displayAllowedNames = buildAllowedSpeakerNameSetWithOverrides(allowedNames, slotNameOverrides);
  return applySpeakerDisplayPolicyToDraft(bookletDraft, {
    allowedNames: displayAllowedNames,
    transcriptFallbackNames,
    slotFallbackMap,
    slotNameOverrides,
  });
}

function extractParticipantsFromSpeakerLabels({ normalizedTranscript = null, bookletDraft = null, workingNotes = null } = {}) {
  const names = [];
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    names.push(entry?.canonical_name);
  }
  for (const segment of normalizedTranscript?.segments || []) {
    names.push(segment?.speaker);
  }
  for (const section of bookletDraft?.sections || []) {
    for (const quote of section?.quotes || []) {
      names.push(quote?.speaker);
    }
    for (const dialogue of section?.dialogue || []) {
      names.push(dialogue?.speaker);
    }
    names.push(...collectParticipantNamesFromDialogueWindows(section?.dialogue_windows));
  }
  for (const section of workingNotes?.sections || []) {
    for (const spark of section?.sparks || []) {
      names.push(spark?.speaker);
    }
    for (const evidence of section?.evidence || []) {
      names.push(evidence?.speaker);
    }
  }
  return dedupeParticipantNames(
    names.filter((name) => name && !isGenericSpeakerLabelValue(name) && !isGenericParticipantLabelValue(name)),
  );
}

function buildRoleBasedSlotOverrides({ normalizedTranscript = null, shownotesText = "" } = {}) {
  const mapping = new Map();
  const roles = extractRoleParticipantNamesFromShownotes(shownotesText);
  const orderedSlots = (normalizedTranscript?.speakerRegistry || [])
    .map((entry) => ({
      slot: cleanLine(entry?.speaker_slot, 24),
      turns: Number(entry?.evidence?.turn_count || 0),
    }))
    .filter((item) => item.slot)
    .sort((left, right) => right.turns - left.turns);
  if (!orderedSlots.length) {
    return mapping;
  }
  const assign = (names, startIndex) => {
    let index = startIndex;
    for (const name of names || []) {
      const slot = orderedSlots[index]?.slot;
      if (!slot) {
        break;
      }
      if (!mapping.has(slot)) {
        mapping.set(slot, name);
      }
      index += 1;
    }
    return index;
  };
  let cursor = 0;
  if (roles.host.length) {
    cursor = assign(roles.host, cursor);
  }
  if (roles.guest.length) {
    assign(roles.guest, cursor);
  }
  return mapping;
}

function deriveParticipantCountCap({ explicitNames = [], speakerNames = [], normalizedTranscript = null } = {}) {
  const slotCount = countDistinctTranscriptSpeakerSlots(normalizedTranscript);
  if (speakerNames.length) {
    return Math.max(speakerNames.length, slotCount || 0);
  }
  if (explicitNames.length >= 2) {
    return Math.max(explicitNames.length, slotCount || 0);
  }
  return slotCount || null;
}

function buildParticipantNamesForExport(params = {}) {
  const sourceImport = params.sourceImport || null;
  const explicitNames = extractExplicitParticipantNames({
    titleCandidates: params.titleCandidates,
    sourceImport,
  });
  const speakerNames = extractDisplayableParticipantNamesFromSpeakerRegistry(
    params.normalizedTranscript,
    explicitNames,
  );
  const explicitNameSet = new Set(explicitNames.map((name) => normalizeSpeakerLabel(name)).filter(Boolean));
  const gatedSpeakerNames = dedupeParticipantNames(speakerNames);
  const participantCountCap = deriveParticipantCountCap({
    explicitNames,
    speakerNames: gatedSpeakerNames,
    normalizedTranscript: params.normalizedTranscript,
  });
  const combined = [];
  const seen = new Set();
  const pushName = (name, { sourceBacked = false } = {}) => {
    const candidate = normalizeParticipantCandidate(name);
    const normalized = normalizeSpeakerLabel(candidate);
    const allowed = sourceBacked
      ? looksLikeSourceBackedParticipantDisplayName(candidate)
      : isLikelyParticipantName(candidate);
    if (!candidate || !normalized || seen.has(normalized) || !allowed) {
      return;
    }
    seen.add(normalized);
    combined.push(candidate);
  };
  for (const name of explicitNames) {
    pushName(name, { sourceBacked: true });
  }
  for (const name of gatedSpeakerNames) {
    pushName(name, { sourceBacked: explicitNameSet.has(normalizeSpeakerLabel(name)) || name.includes("@") });
  }
  const combinedNames = combined.slice(0, participantCountCap || 6);
  if (!params.normalizedTranscript) {
    return combinedNames;
  }
  const slotMap = buildConfidentSlotNameMap(params.normalizedTranscript, combinedNames);
  if (!slotMap.size) {
    return combinedNames;
  }
  const alignedNames = combinedNames.filter((name) => {
    const normalized = cleanLine(name, 24);
    if (!normalized) {
      return false;
    }
    for (const mappedName of slotMap.values()) {
      if (normalizeSpeakerLabel(mappedName) === normalizeSpeakerLabel(normalized)) {
        return true;
      }
    }
    return false;
  });
  return alignedNames.length >= 1 ? alignedNames : combinedNames;
}

function shouldSuppressParticipantDisplay(participantNames = [], normalizedTranscript = null) {
  const distinctSlots = countDistinctTranscriptSpeakerSlots(normalizedTranscript);
  if (distinctSlots < 2) {
    return false;
  }
  const displayNames = (participantNames || []).filter(
    (name) => name && !isGenericSpeakerLabelValue(name) && !isGenericParticipantLabelValue(name),
  );
  return displayNames.length < 2;
}

export function deriveSourceMetaForExport(params = {}) {
  const sourceImport = params.sourceImport || null;
  const sourceTitle = cleanLine(sourceImport?.sourceTitle || params.titleCandidates?.sourceTitle, 180);
  const canonicalEpisodeUrl = cleanLine(
    sourceImport?.canonicalEpisodeUrl || sourceImport?.sourceUrl || params.metadata?.episode_url,
    1000,
  );
  const slotCount = countDistinctTranscriptSpeakerSlots(params.normalizedTranscript);
  const shownotesNames = dedupeParticipantNames([
    ...extractParticipantValuesFromSourceTitle(sourceTitle).flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
    ...extractParticipantValuesFromShownotes(sourceImport?.shownotesText || "").flatMap((value) => parseParticipantDisplayNamesFromSourceValue(value)),
  ], { sourceBacked: true });
  if (SPEAKER_BASELINE_MODE) {
    const explicitShownotesNames = extractExplicitParticipantNamesFromShownotesOnly(sourceImport?.shownotesText || "");
    const shownotesRoles = extractRoleParticipantNamesFromShownotes(sourceImport?.shownotesText || "");
    const hasSingleExplicitHost =
      slotCount <= 1 &&
      explicitShownotesNames.length === 1 &&
      shownotesRoles.host.length === 1 &&
      shownotesRoles.guest.length === 0;
    const hasSingleExplicitParticipantCard =
      slotCount <= 1 &&
      explicitShownotesNames.length === 1 &&
      shownotesRoles.host.length === 0 &&
      shownotesRoles.guest.length === 0 &&
      /本期人物\s*[:：]?/u.test(sourceImport?.shownotesText || "");
    let participantNames = [];
    if (explicitShownotesNames.length >= 2) {
      participantNames = explicitShownotesNames;
    } else if (hasSingleExplicitHost || hasSingleExplicitParticipantCard) {
      participantNames = explicitShownotesNames;
    }
    return {
      sourceTitle,
      canonicalEpisodeUrl,
      participantNames,
    };
  }
  const shownotesRoles = extractRoleParticipantNamesFromShownotes(sourceImport?.shownotesText || "");
  const hasCompleteShownotesList = shownotesRoles.host.length > 0 && shownotesRoles.guest.length > 0;
  const alignedNames = buildParticipantNamesForExport(params);
  const alignedSet = new Set(alignedNames.map((name) => normalizeSpeakerLabel(name)).filter(Boolean));
  let participantNames = [];
  let isShownotesBacked = false;
  const hasGenericSlot = hasResidualGenericSpeakerSlot(params.normalizedTranscript);
  if (shownotesNames.length) {
    if (hasCompleteShownotesList) {
      const alignedShownotesSet = buildAlignedSourceParticipantNameSet({
        sourceParticipants: shownotesNames,
        normalizedTranscript: params.normalizedTranscript,
        shownotesText: sourceImport?.shownotesText || "",
      });
      const normalizedShownotes = shownotesNames.map((name) => normalizeSpeakerLabel(name)).filter(Boolean);
      const isFullyAligned = normalizedShownotes.length > 0 && normalizedShownotes.every((name) => alignedShownotesSet.has(name));
      if (isFullyAligned) {
        participantNames = shownotesNames;
        isShownotesBacked = true;
      }
    } else if (slotCount <= 1) {
      participantNames = shownotesNames;
      isShownotesBacked = true;
    } else if (shownotesNames.length >= slotCount) {
      participantNames = shownotesNames;
      isShownotesBacked = true;
    } else if (hasGenericSlot && shownotesNames.length >= 2) {
      participantNames = shownotesNames;
      isShownotesBacked = true;
    }
  }
  if (participantNames.length && !isShownotesBacked) {
    participantNames = participantNames.filter((name) => alignedSet.has(normalizeSpeakerLabel(name)));
  }
  if (!participantNames.length) {
    participantNames = [];
  }

  return {
    sourceTitle,
    canonicalEpisodeUrl,
    participantNames,
  };
}

function paragraphize(input) {
  const normalized = String(input || "")
    .split(/\n{2,}/)
    .map((item) => item.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return normalized.length ? normalized : [String(input || "").replace(/\s+/g, " ").trim()].filter(Boolean);
}

function isEnglishContentLanguage(language) {
  return /^en(?:[-_]|$)/i.test(String(language || "").trim());
}

function getEpubCopy(language) {
  if (isEnglishContentLanguage(language)) {
    return {
      introTitle: "Introduction",
      navTitleSuffix: "Table of Contents",
      sourceInfo: "Source Info",
      sourceTitle: "Source Title",
      sourceLink: "Source Link",
      participants: "Participants",
      summary: "What This Covers",
      contents: "Contents",
      sectionIntro: "What This Section Covers",
      conceptNote: "Key Concept",
      argumentPyramid: "Main Ideas and Evidence",
      claims: "Main Ideas",
      why: "Why It Matters",
      butAlso: "Also Keep In Mind",
      evidence: "Supporting Evidence and Examples",
      quotes: "Selected Quotes",
      dialogue: "Key Dialogue",
      creator: "Compiled from transcript (extension local)",
    };
  }
  return {
    introTitle: "导读",
    navTitleSuffix: "导航",
    sourceInfo: "来源信息",
    sourceInfoSpeakerNote: "逐字稿中的发言人识别可能存在偏差，后文人物称呼与本期人物名单不完全一致时，请以节目原始信息为准。",
    sourceTitle: "来源标题",
    sourceLink: "来源链接",
    participants: "本期人物",
    summary: "这期在讲什么",
    contents: "目录",
    sectionIntro: "这一部分在讲什么",
    conceptNote: "关键概念补充",
    argumentPyramid: "主要观点与论据",
    claims: "主要观点",
    why: "为什么这么说",
    butAlso: "但也要看到",
    evidence: "主要论据与例子",
    quotes: "原话摘录",
    dialogue: "关键对话",
    creator: "由播客转写整理（extension local）",
  };
}

function formatSpeakerText(entry) {
  if (typeof entry === "string") {
    return entry;
  }
  if (!entry?.text) {
    return "";
  }
  return entry.speaker ? `${entry.speaker}：${entry.text}` : entry.text;
}

function formatDialogueText(entry) {
  const text = trimDialogueLeadIn(formatSpeakerText(entry));
  return text.replace(/\s+((?:[A-Za-z][A-Za-z0-9_-]{0,15}|[\u4e00-\u9fa5·]{1,12})[：:])/g, "\n$1");
}

function renderEntryBlock(label, entries, variant) {
  if (!entries?.length) {
    return "";
  }
  return [
    `<div class="section-label">${escapeXml(label)}</div>`,
    `<div class="entry-group ${escapeXml(variant)}">`,
    entries
      .map((entry) => {
        const text = variant === "dialogue" ? formatDialogueText(entry) : formatSpeakerText(entry);
        return `<blockquote>${escapeXml(text)}</blockquote>`;
      })
      .join(""),
    "</div>",
  ].join("");
}

function renderDialogueWindowBlock(label, windows) {
  if (!windows?.length) {
    return "";
  }
  return [
    `<div class="section-label">${escapeXml(label)}</div>`,
    `<div class="entry-group dialogue-windows">`,
    windows
      .map((window) => {
        const startTimestamp = cleanLine(window?.turns?.[0]?.timestamp, 24);
        const turns = (window?.turns || [])
          .map((turn) => {
            const text = cleanLine(turn?.text, 280);
            if (!text) {
              return "";
            }
            const speaker = cleanLine(turn?.speaker, 40);
            return speaker
              ? `<p class="dialogue-turn"><span class="dialogue-speaker">${escapeXml(speaker)}：</span>${escapeXml(text)}</p>`
              : `<p class="dialogue-turn">${escapeXml(text)}</p>`;
          })
          .filter(Boolean)
          .join("");
        if (!turns) {
          return "";
        }
        return `<blockquote class="dialogue-box">${startTimestamp ? `<div class="dialogue-start-time">${escapeXml(startTimestamp)}</div>` : ""}${turns}</blockquote>`;
      })
      .filter(Boolean)
      .join(""),
    "</div>",
  ].join("");
}

function renderArgumentPyramid(section, copy) {
  if (!section.claims?.length && !section.why?.length && !section.butAlso?.length && !section.evidence?.length) {
    return "";
  }
  const parts = [`<div class="section-label">${escapeXml(copy.argumentPyramid)}</div>`, `<div class="argument-group">`];
  if (section.claims?.length) {
    parts.push(`<div class="argument-subtitle">${escapeXml(copy.claims)}</div>`);
    parts.push(`<ul class="argument-list claims">${section.claims.map((claim) => `<li>${escapeXml(claim)}</li>`).join("")}</ul>`);
  }
  if (section.why?.length) {
    parts.push(`<div class="argument-subtitle">${escapeXml(copy.why)}</div>`);
    parts.push(`<ul class="argument-list why">${section.why.map((item) => `<li>${escapeXml(item)}</li>`).join("")}</ul>`);
  }
  if (section.butAlso?.length) {
    parts.push(`<div class="argument-subtitle">${escapeXml(copy.butAlso)}</div>`);
    parts.push(`<ul class="argument-list but-also">${section.butAlso.map((item) => `<li>${escapeXml(item)}</li>`).join("")}</ul>`);
  }
  if (section.evidence?.length) {
    parts.push(`<div class="argument-subtitle">${escapeXml(copy.evidence)}</div>`);
    parts.push(`<ul class="argument-list evidence">${section.evidence.map((item) => `<li>${escapeXml(formatSpeakerText(item))}</li>`).join("")}</ul>`);
  }
  parts.push(`</div>`);
  return parts.join("");
}

function renderDraftSectionBody(section, copy) {
  const parts = [];
  if (section.intro) {
    parts.push(`<div class="section-label">${escapeXml(copy.sectionIntro)}</div>`);
    parts.push(...paragraphize(section.intro).map((paragraph) => `<p class="intro">${escapeXml(paragraph)}</p>`));
  }
  if (section.conceptNote) {
    parts.push(`<div class="section-label">${escapeXml(copy.conceptNote)}</div>`);
    parts.push(...paragraphize(section.conceptNote).map((paragraph) => `<p class="concept-note">${escapeXml(paragraph)}</p>`));
  }
  parts.push(renderArgumentPyramid(section, copy));
  parts.push(renderEntryBlock(copy.quotes, section.quotes, "quotes"));
  parts.push(renderDialogueWindowBlock(copy.dialogue, section.dialogue_windows));
  if (!section.dialogue_windows?.length) {
    parts.push(renderEntryBlock(copy.dialogue, section.dialogue, "dialogue"));
  }

  if (!parts.filter(Boolean).length) {
    return paragraphize(section.body)
      .map((paragraph) => `<p>${escapeXml(paragraph)}</p>`)
      .join("");
  }
  return parts.filter(Boolean).join("");
}

function composeLabeledParagraph(label, lines) {
  const content = (lines || []).map((item) => cleanLine(item, 2_000)).filter(Boolean).join("\n");
  if (!label || !content) {
    return "";
  }
  return `${label}：${content}`;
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
      lines.push(...section.evidence.map((item) => `• ${formatSpeakerText(item)}`));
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

function cleanIntroLine(input, maxLength = 220) {
  return cleanLine(input, maxLength);
}

function isLikelySpeakerName(input) {
  const candidate = cleanLine(input, 24);
  if (!candidate) {
    return false;
  }
  if (/^[A-Za-z][A-Za-z0-9_-]{0,15}$/.test(candidate)) {
    return true;
  }
  if (!/^[\u4e00-\u9fa5·]{1,8}$/.test(candidate)) {
    return false;
  }
  return candidate.length <= 6;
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

function countLiteralOccurrences(text, needle) {
  if (!needle) {
    return 0;
  }
  return String(text || "").split(needle).length - 1;
}

function countDistinctSpeakerSlots(normalizedTranscript) {
  return new Set(
    (normalizedTranscript?.segments || [])
      .map((segment) => normalizeSpeakerLabel(segment?.speaker))
      .filter(Boolean),
  ).size;
}

function isShortChineseSpeakerName(input) {
  return /^[\u4e00-\u9fa5·]{2,4}$/.test(cleanLine(input, 24));
}

function collapseRepeatedSpeakerNameTail(input) {
  return cleanLine(input, 24).replace(/([\u4e00-\u9fa5·A-Za-z])\1+$/u, "$1");
}

function computeEditDistance(left, right) {
  if (!left || !right) {
    return Number.POSITIVE_INFINITY;
  }
  if (left === right) {
    return 0;
  }
  const leftLen = left.length;
  const rightLen = right.length;
  if (Math.abs(leftLen - rightLen) > 1 || leftLen > 4 || rightLen > 4) {
    return Number.POSITIVE_INFINITY;
  }
  const dp = Array.from({ length: leftLen + 1 }, () => Array(rightLen + 1).fill(0));
  for (let i = 0; i <= leftLen; i += 1) {
    dp[i][0] = i;
  }
  for (let j = 0; j <= rightLen; j += 1) {
    dp[0][j] = j;
  }
  for (let i = 1; i <= leftLen; i += 1) {
    for (let j = 1; j <= rightLen; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost,
      );
    }
  }
  return dp[leftLen][rightLen];
}

function extractCjkMatchKey(input) {
  const candidate = normalizeParticipantCandidate(input);
  if (!candidate) {
    return "";
  }
  const matches = candidate.match(/[\u4e00-\u9fa5·]+/g) || [];
  if (!matches.length) {
    return "";
  }
  const longest = matches.sort((a, b) => b.length - a.length)[0] || "";
  return cleanLine(longest, 24);
}

function buildUniqueCjkKeyMap(names = []) {
  const counts = new Map();
  const keyToName = new Map();
  for (const name of names || []) {
    const key = extractCjkMatchKey(name);
    if (!key || key.length < 2) {
      continue;
    }
    counts.set(key, (counts.get(key) || 0) + 1);
    if (!keyToName.has(key)) {
      keyToName.set(key, name);
    }
  }
  const output = new Map();
  for (const [key, name] of keyToName.entries()) {
    if (counts.get(key) === 1) {
      output.set(key, name);
    }
  }
  return output;
}

function inferNearSpellingSlotOverrides({
  sourceParticipants = [],
  normalizedTranscript = null,
  shownotesText = "",
} = {}) {
  const mapping = new Map();
  const candidateByKey = buildUniqueCjkKeyMap(sourceParticipants);
  const slotCount = countDistinctTranscriptSpeakerSlots(normalizedTranscript);
  const allowSingleSpeakerRepair = slotCount <= 1 && candidateByKey.size === 1;
  if (!candidateByKey.size || (!hasResidualGenericSpeakerSlot(normalizedTranscript) && !allowSingleSpeakerRepair)) {
    return mapping;
  }
  const normalizedShownotes = cleanBlockText(shownotesText).replace(/\s+/g, "");
  const transcriptText = buildNormalizedTranscriptText(normalizedTranscript);
  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    const slot = cleanLine(entry?.speaker_slot, 24);
    const speakerName = normalizeParticipantCandidate(entry?.canonical_name);
    if (!slot || !speakerName) {
      continue;
    }
    if (isGenericSpeakerLabelValue(speakerName) || isGenericParticipantLabelValue(speakerName)) {
      continue;
    }
    const speakerKey = extractCjkMatchKey(speakerName);
    if (!speakerKey || speakerKey.length < 2) {
      continue;
    }
    if (normalizedShownotes.includes(speakerKey)) {
      continue;
    }
    const matches = [];
    for (const [candidateKey, candidateName] of candidateByKey.entries()) {
      if (!normalizedShownotes.includes(candidateKey)) {
        continue;
      }
      const distance = computeEditDistance(candidateKey, speakerKey);
      if (distance <= 1) {
        matches.push({ key: candidateKey, name: candidateName });
      }
    }
    if (!matches.length) {
      continue;
    }
    let resolved = "";
    if (matches.length === 1) {
      resolved = matches[0].name;
    } else {
      const counts = matches.map((match) => ({
        name: match.name,
        key: match.key,
        count: countLiteralOccurrences(transcriptText, match.key),
      }));
      counts.sort((left, right) => left.count - right.count || left.name.localeCompare(right.name, "zh-Hans-CN"));
      if (counts[0].count < counts[1].count) {
        resolved = counts[0].name;
      }
    }
    if (resolved) {
      mapping.set(slot, resolved);
    }
  }
  return mapping;
}

function inferSpeakerMergeSlotOverrides({
  normalizedTranscript = null,
  confirmedParticipants = [],
  shownotesText = "",
} = {}) {
  const mapping = new Map();
  const confirmedNames = dedupeParticipantNames(confirmedParticipants || [], { sourceBacked: true })
    .filter((name) => name && !isGenericSpeakerLabelValue(name) && !isGenericParticipantLabelValue(name));
  const fallbackConfirmed = new Set();
  if (!confirmedNames.length) {
    for (const entry of normalizedTranscript?.speakerRegistry || []) {
      const name = cleanLine(entry?.canonical_name, 24);
      if (!name || isGenericSpeakerLabelValue(name) || isGenericParticipantLabelValue(name)) {
        continue;
      }
      const evidence = entry?.evidence || {};
      if ((evidence?.speaker_label_hits || 0) >= 8 || (evidence?.turn_count || 0) >= 12) {
        fallbackConfirmed.add(name);
      }
    }
  }
  const confirmedPool = confirmedNames.length ? confirmedNames : [...fallbackConfirmed];
  const shownotesNames = extractParticipantNamesFromShownotesOnly(shownotesText);
  if (!normalizedTranscript || confirmedPool.length < 2) {
    return mapping;
  }
  const slotEntries = (normalizedTranscript?.speakerRegistry || [])
    .map((entry) => ({
      slot: cleanLine(entry?.speaker_slot, 24),
      canonical: cleanLine(entry?.canonical_name, 24),
      turns: Number(entry?.evidence?.turn_count || 0),
    }))
    .filter((entry) => entry.slot);
  if (slotEntries.length < 3) {
    return mapping;
  }
  const slotMap = buildConfidentSlotNameMap(normalizedTranscript, confirmedPool);
  if (slotMap.size !== confirmedPool.length) {
    return mapping;
  }
  const totalSlots = new Set(slotEntries.map((entry) => normalizeSpeakerLabel(entry.slot))).size;
  if (totalSlots !== confirmedPool.length + 2) {
    return mapping;
  }
  const mappedSlots = new Set([...slotMap.keys()].map((slot) => normalizeSpeakerLabel(slot)));
  const unknownSlots = slotEntries.filter((entry) => !mappedSlots.has(normalizeSpeakerLabel(entry.slot)));
  if (unknownSlots.length !== 2) {
    return mapping;
  }
  const [slotA, slotB] = unknownSlots;
  const maxTurns = Math.max(slotA.turns, slotB.turns, 1);
  const lowTurnThreshold = Math.min(8, Math.ceil(maxTurns * 0.2));
  if (slotA.turns > lowTurnThreshold && slotB.turns > lowTurnThreshold) {
    return mapping;
  }
  const slotAIsGeneric = isGenericSpeakerLabelValue(slotA.canonical);
  const slotBIsGeneric = isGenericSpeakerLabelValue(slotB.canonical);
  if (!slotAIsGeneric && !slotBIsGeneric) {
    return mapping;
  }
  const dialogueWindows = normalizedTranscript?.dialogueWindows || [];
  for (const window of dialogueWindows) {
    const slots = new Set((window?.speaker_slots || []).map((slot) => normalizeSpeakerLabel(slot)));
    if (slots.has(normalizeSpeakerLabel(slotA.slot)) && slots.has(normalizeSpeakerLabel(slotB.slot))) {
      return mapping;
    }
  }
  let targetName = "";
  let sourceSlot = "";
  if (!slotAIsGeneric && slotBIsGeneric) {
    targetName = slotA.canonical;
    sourceSlot = slotB.slot;
  } else if (!slotBIsGeneric && slotAIsGeneric) {
    targetName = slotB.canonical;
    sourceSlot = slotA.slot;
  } else {
    const dominant = slotA.turns >= slotB.turns ? slotA : slotB;
    const secondary = dominant === slotA ? slotB : slotA;
    targetName = dominant.canonical;
    sourceSlot = secondary.slot;
  }
  if (!targetName || !sourceSlot) {
    return mapping;
  }
  mapping.set(sourceSlot, targetName);
  return mapping;
}

function isClearlyNonNameAliasCandidate(input) {
  const candidate = cleanLine(input, 24);
  if (!candidate) {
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

function buildNormalizedTranscriptText(normalizedTranscript) {
  return (normalizedTranscript?.segments || [])
    .map((segment) => {
      const speaker = cleanLine(segment?.speaker, 24);
      const text = cleanLine(segment?.text, 240);
      if (speaker && text) {
        return `${speaker}：${text}`;
      }
      return speaker || text || "";
    })
    .filter(Boolean)
    .join("\n");
}

function extractGuestNamesFromTitle(titleHint) {
  const titleLine = cleanLine(titleHint, 180);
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
  return dedupeSpeakerNames(names);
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

function replaceAllLiteral(text, from, to) {
  if (!from || from === to) {
    return String(text || "");
  }
  return String(text || "").split(from).join(to);
}

function escapeRegExp(input) {
  return String(input || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripRiskyNarrativeGlosses(text, language = "zh-CN") {
  const raw = String(text || "");
  if (!raw || language !== "zh-CN") {
    return raw;
  }
  return raw
    .replace(/[“"'']\s*[a-z][a-z0-9 .:'"’_\-\/]{3,40}\s*[”"'']\s*在(?:此处|这里)?指/gu, "这里指")
    .replace(/\b[a-z][a-z0-9 .:'"’_\-\/]{3,40}\b\s*在(?:此处|这里)?指/gu, "这里指")
    .replace(/((?:《[^》]{1,40}》|“[^”]{1,24}”|「[^」]{1,24}」|[\u4e00-\u9fa5A-Za-z0-9·]{2,24}))\s*[（(][A-Za-z][A-Za-z0-9 .:'"’_\-\/]{1,60}[）)]/gu, "$1")
    .replace(/[“"']?\bgrief\s+(?:point|porn)\b[”"']?/giu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function normalizeClausePunctuation(text) {
  return String(text || "")
    .replace(/[，,]{2,}/g, "，")
    .replace(/[。！？!?]{2,}/g, (match) => match[0])
    .replace(/[，,]\s*[。！？!?]/g, (match) => match.trim().slice(-1))
    .replace(/^[，,\s]+|[，,\s]+$/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

function stripUnsupportedEnglishNamedClauses(text, supportText, language = "zh-CN") {
  const raw = String(text || "");
  if (!raw || language !== "zh-CN") {
    return raw;
  }
  const support = String(supportText || "");
  let output = raw;
  const names = [...new Set(output.match(/\b[A-Z][A-Za-z.'-]{1,20}(?:\s+[A-Z][A-Za-z.'-]{1,20}){1,2}\b/g) || [])];
  for (const name of names) {
    if (countLiteralOccurrences(support, name) > 0) {
      continue;
    }
    const escaped = escapeRegExp(name);
    output = output.replace(new RegExp(`(?:[，,、]?(?:以及|并|和|及)?[^，。！？!?]{0,24}${escaped}[^，。！？!?]{0,48})`, "gu"), "");
  }
  return normalizeClausePunctuation(output);
}

function buildSectionSupportText(section) {
  return [
    cleanLine(section?.heading, 120),
    ...(section?.evidence || []).map((item) => cleanLine(formatSpeakerText(item), 320)),
    ...(section?.sparks || []).map((item) => cleanLine(formatSpeakerText(item), 320)),
    ...(section?.quotes || []).map((item) => cleanLine(formatSpeakerText(item), 320)),
    ...(section?.dialogue || []).map((item) => cleanLine(formatSpeakerText(item), 480)),
    ...((section?.dialogue_windows || []).flatMap((window) => (window?.turns || []).map((turn) => cleanLine(formatSpeakerText(turn), 320)))),
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeSectionMatchKey(value) {
  return cleanLine(value, 80)
    .replace(/[\s\u3000]+/g, "")
    .replace(/[^\p{L}\p{N}\u4e00-\u9fa5]+/gu, "");
}

function findMatchingSupportSection(section, sections, index) {
  const sectionKey = normalizeSectionMatchKey(section?.heading);
  if (sectionKey) {
    const exact = (sections || []).find((candidate) => normalizeSectionMatchKey(candidate?.heading) === sectionKey);
    if (exact) {
      return exact;
    }
    const fuzzy = (sections || []).find((candidate) => {
      const candidateKey = normalizeSectionMatchKey(candidate?.heading);
      return candidateKey && (candidateKey.includes(sectionKey) || sectionKey.includes(candidateKey));
    });
    if (fuzzy) {
      return fuzzy;
    }
  }
  return (sections || [])[index] || null;
}

function sanitizeSectionFieldForExport(text, supportText, language = "zh-CN") {
  const cleaned = rewriteKnownRiskyReferencesForExport(
    stripUnsupportedEnglishNamedClauses(stripRiskyNarrativeGlosses(text, language), supportText, language),
    supportText,
    language,
  );
  if (!cleaned) {
    return "";
  }
  const stripped = cleaned.replace(/[《》“”"'‘’()（）\[\]【】\s]+/g, "").replace(/[。．.…·、，,;；:：!?！？]/g, "");
  if (!stripped) {
    return "";
  }
  return cleaned;
}

function stripLeadingTitlePunctuation(text) {
  const candidate = cleanLine(text, 120);
  if (!candidate) {
    return "";
  }
  return candidate.replace(/^[\s:：、，。.\-—·•]+/u, "").trim();
}

function cleanClaimListItems(items = []) {
  const cleaned = (items || [])
    .map((item) => cleanLine(item, 240))
    .filter(Boolean);
  if (!cleaned.length) {
    return [];
  }
  const output = [];
  for (const item of cleaned) {
    if (!item) {
      continue;
    }
    const stripped = item.replace(/[“”"'‘’()（）\[\]【】]/g, "").trim();
    if (!stripped || stripped.length < 6) {
      if (output.length) {
        output[output.length - 1] = cleanLine(`${output[output.length - 1]} ${item}`, 240);
      }
      continue;
    }
    if (/[，,]$/.test(stripped)) {
      if (output.length) {
        output[output.length - 1] = cleanLine(`${output[output.length - 1]} ${item}`, 240);
      }
      continue;
    }
    output.push(item);
  }
  return output;
}

function sanitizeTitleFieldForExport(text, supportText, language = "zh-CN") {
  const original = cleanLine(text, 180);
  const sanitized = sanitizeSectionFieldForExport(original, supportText, language);
  if (sanitized) {
    return sanitized;
  }
  return rewriteKnownRiskyReferencesForExport(stripRiskyNarrativeGlosses(original, language), supportText, language) || original;
}

function hasSupportedLiteral(supportText, literal) {
  const candidate = cleanLine(literal, 120);
  return Boolean(candidate) && countLiteralOccurrences(String(supportText || ""), candidate) > 0;
}

function extractSupportedChineseWorkTitles(supportText) {
  return [...new Set(
    (String(supportText || "").match(/《([^》]{1,24})》/gu) || [])
      .map((match) => match.slice(1, -1).trim())
      .filter((item) => item.length >= 2),
  )];
}

function buildExplicitEnglishToChineseWorkMap(supportText) {
  const support = String(supportText || "");
  const output = new Map();
  const patterns = [
    /《([^》]{1,24})》\s*[（(]\s*([A-Za-z][A-Za-z0-9 .:'"’_\-\/]{1,60})\s*[）)]/gu,
    /([「“"]?[\u4e00-\u9fa5]{2,24}[」”"]?)\s*[（(]\s*([A-Za-z][A-Za-z0-9 .:'"’_\-\/]{1,60})\s*[）)]/gu,
  ];
  for (const pattern of patterns) {
    for (const match of support.matchAll(pattern)) {
      const chinese = cleanLine(String(match[1] || "").replace(/^[「“"]|[」”"]$/g, ""), 60);
      const english = cleanLine(match[2], 80);
      if (chinese && english) {
        output.set(english.toLowerCase(), chinese);
      }
    }
  }
  return output;
}

function extractEnglishTitleCandidates(text) {
  const matches = String(text || "").match(/[A-Z][A-Za-z0-9'’:\-]*(?:\s+[A-Z][A-Za-z0-9'’:\-]*){0,4}/g) || [];
  return matches
    .map((item) => cleanLine(item, 60))
    .filter((item) => item.length >= 3 && /[A-Za-z]{3,}/.test(item));
}

function guardUnsupportedWorkBindings(text, supportText) {
  let output = String(text || "");
  if (!output) {
    return output;
  }
  const supportedTitles = extractSupportedChineseWorkTitles(supportText);
  const explicitEnglishMap = buildExplicitEnglishToChineseWorkMap(supportText);
  const supportedEnglish = new Set([...explicitEnglishMap.keys()].map((item) => item.toLowerCase()));
  const sentences = output.match(/[^。！？!?]+[。！？!?]?/gu) || [output];
  const processed = sentences.map((sentence) => {
    const chineseMatches = [...sentence.matchAll(/《([^》]{2,24})》/gu)].map((match) => ({
      full: match[0],
      title: cleanLine(match[1], 24),
    }));
    const englishCandidates = extractEnglishTitleCandidates(sentence);
    const isLikelyPlatformMention = (candidate) => {
      const escaped = escapeRegExp(candidate);
      return (
        new RegExp(`${escaped}\\s*(?:平台|平台上|流媒体|频道|台|播出|上线|发行)`, "iu").test(sentence) ||
        new RegExp(`(?:平台|流媒体|频道|播出|上线|发行)\\s*${escaped}`, "iu").test(sentence)
      );
    };
    const filteredEnglishCandidates = englishCandidates.filter((candidate) => !isLikelyPlatformMention(candidate));
    const totalTitles = chineseMatches.length + filteredEnglishCandidates.length;
    if (totalTitles < 2) {
      return sentence;
    }
    const supportedChineseCount = chineseMatches.filter((entry) => supportedTitles.includes(entry.title)).length;
    const supportedEnglishCount = filteredEnglishCandidates.filter((entry) => supportedEnglish.has(entry.toLowerCase())).length;
    const supportedCount = supportedChineseCount + supportedEnglishCount;
    if (supportedCount === totalTitles) {
      return sentence;
    }
    let revised = sentence;
    if (supportedCount > 0) {
      for (const entry of chineseMatches) {
        if (!supportedTitles.includes(entry.title)) {
          revised = revised.replace(entry.full, "");
        }
      }
      // keep unsupported English titles to preserve meaning unless explicitly contradicted
    } else {
      revised = revised.replace(/《[^》]{2,24}》/gu, "这部作品");
      revised = revised.replace(/(?:这部作品[\s、,，和与及]*){2,}/gu, "这部作品");
    }
    return normalizeClausePunctuation(revised)
      .replace(/(?:这部作品)(?:\s*(?:和|与|及|、|,|，)\s*这部作品)+/gu, "这部作品")
      .replace(/([\u4e00-\u9fa5])\s+(这部作品)/gu, "$1$2")
      .replace(/(这部作品)\s+([\u4e00-\u9fa5])/gu, "$1$2")
      .replace(/\s+/g, " ")
      .trim();
  });
  return processed.join("");
}

function collapseUnsupportedQuotedTitleExpansion(text, supportText) {
  let output = String(text || "");
  if (!output) {
    return output;
  }
  const supportedTitles = extractSupportedChineseWorkTitles(supportText);
  if (!supportedTitles.length) {
    return output;
  }
  return output.replace(/《([^》]{2,24})》/gu, (fullMatch, rawTitle) => {
    const title = cleanLine(rawTitle, 24);
    if (!title || supportedTitles.includes(title)) {
      return fullMatch;
    }
    const fallback = supportedTitles
      .filter((candidate) => candidate.length >= 2 && title.length > candidate.length && title.length - candidate.length <= 4)
      .sort((left, right) => right.length - left.length)
      .find((candidate) => title.startsWith(candidate) || title.endsWith(candidate));
    return fallback ? `《${fallback}》` : fullMatch;
  });
}

function stripUnsupportedWorkIdentityClaims(text, supportText, language = "zh-CN") {
  let output = String(text || "");
  if (!output || language !== "zh-CN") {
    return output;
  }
  const supportedTitles = extractSupportedChineseWorkTitles(supportText);
  const isLatinLookingTitle = (value) => /[A-Za-z]/.test(cleanLine(value, 24));
  const pickSaferTitle = (leftTitle, rightTitle) => {
    const left = cleanLine(leftTitle, 24);
    const right = cleanLine(rightTitle, 24);
    if (!left) {
      return right ? `《${right}》` : "";
    }
    if (!right) {
      return `《${left}》`;
    }
    const leftSupported = supportedTitles.includes(left);
    const rightSupported = supportedTitles.includes(right);
    if (leftSupported && !rightSupported) {
      return `《${left}》`;
    }
    if (rightSupported && !leftSupported) {
      return `《${right}》`;
    }
    if (isLatinLookingTitle(left) && !isLatinLookingTitle(right)) {
      return `《${right}》`;
    }
    if (isLatinLookingTitle(right) && !isLatinLookingTitle(left)) {
      return `《${left}》`;
    }
    return `《${left}》`;
  };

  output = output.replace(
    /(《([^》]{2,24})》)\s*[（(]([^）)]{0,120}?(?:实为|其实是|实际是|实际为|也就是|讨论中曾提及|并非|改编自|灵感来源于?|原型来自)[^）)]*?《([^》]{2,24})》[^）)]*?)[）)]/gu,
    (fullMatch, leftFull, leftTitle, _note, rightTitle) => pickSaferTitle(leftTitle, rightTitle) || leftFull || fullMatch,
  );

  output = output.replace(
    /《([^》]{2,24})》[^。；\n]{0,36}?(?:实为|其实是|实际是|实际为|也就是|即)\s*《([^》]{2,24})》/gu,
    (fullMatch, leftTitle, rightTitle) => pickSaferTitle(leftTitle, rightTitle) || fullMatch,
  );

  output = output.replace(
    /本节讨论的(?:电影|作品|剧集|片子)?实际为《([^》]{2,24})》[^。；\n]{0,120}?并非[^。；\n]{0,120}?《([^》]{2,24})》[^。；\n]{0,120}?[。；]?/gu,
    (_fullMatch, leftTitle, rightTitle) => {
      const saferTitle = pickSaferTitle(leftTitle, rightTitle);
      return saferTitle ? `本节围绕${saferTitle}展开讨论。` : "本节围绕这部作品展开讨论。";
    },
  );

  return normalizeClausePunctuation(output)
    .replace(/[（(]\s*[）)]/g, "")
    .trim();
}

function prioritizeExplicitChineseWorkAliases(text, supportText) {
  let output = String(text || "");
  if (!output) {
    return output;
  }
  const aliasMap = buildExplicitEnglishToChineseWorkMap(supportText);
  for (const [english, chinese] of aliasMap) {
    const escaped = escapeRegExp(english);
    output = output.replace(new RegExp(`《\\s*${escaped}\\s*》`, "giu"), `《${chinese}》`);
  }
  return output;
}

function rewriteKnownRiskyReferencesForExport(text, supportText, language = "zh-CN") {
  let output = String(text || "");
  if (!output || language !== "zh-CN") {
    return output;
  }
  output = prioritizeExplicitChineseWorkAliases(output, supportText);
  output = stripUnsupportedWorkIdentityClaims(output, supportText, language);
  output = guardUnsupportedWorkBindings(output, supportText);
  output = collapseUnsupportedQuotedTitleExpansion(output, supportText);
  return normalizeClausePunctuation(output)
    .replace(/《《/g, "《")
    .replace(/》》/g, "》")
    .replace(/《\s*》/g, "")
    .replace(/《\s+/g, "《")
    .replace(/\s+》/g, "》")
    .replace(/这里在(?:此处|这里)?指/gu, "这里指")
    .trim();
}

function sanitizeWorkingNotesForExport(workingNotes, language = "zh-CN", options = {}) {
  if (!workingNotes) {
    return workingNotes;
  }
  const combinedSupport = [
    (workingNotes.sections || []).map((section) => buildSectionSupportText(section)).join("\n"),
    cleanBlockText(options.globalSupportText, 24_000),
  ]
    .filter(Boolean)
    .join("\n");
  const summaryOffset = (workingNotes.summary || []).length === (workingNotes.sections || []).length + 1 ? 1 : 0;
  return {
    ...workingNotes,
    title: sanitizeTitleFieldForExport(workingNotes.title, combinedSupport, language),
    summary: (workingNotes.summary || []).map((item, index) => {
      const supportSection = summaryOffset ? workingNotes.sections?.[index - 1] : workingNotes.sections?.[index];
      const supportText = [
        supportSection ? buildSectionSupportText(supportSection) : "",
        cleanBlockText(options.globalSupportText, 24_000),
      ]
        .filter(Boolean)
        .join("\n");
      return sanitizeSectionFieldForExport(item, supportText, language);
    }),
    sections: (workingNotes.sections || []).map((section) => {
      const supportText = [
        buildSectionSupportText(section),
        cleanBlockText(options.globalSupportText, 24_000),
      ]
        .filter(Boolean)
        .join("\n");
      return {
        ...section,
        heading: stripLeadingTitlePunctuation(
          rewriteKnownRiskyReferencesForExport(stripRiskyNarrativeGlosses(section.heading, language), supportText, language),
        ),
        gist: sanitizeSectionFieldForExport(section.gist, supportText, language),
        claims: (section.claims || []).map((item) => sanitizeSectionFieldForExport(item, supportText, language)),
      };
    }),
  };
}

function sanitizeBookletDraftForExport(bookletDraft, workingNotes, language = "zh-CN", options = {}) {
  if (!bookletDraft) {
    return bookletDraft;
  }
  const noteSections = workingNotes?.sections || [];
  const combinedSupport = [
    noteSections.map((section) => buildSectionSupportText(section)).join("\n"),
    cleanBlockText(options.globalSupportText, 24_000),
  ]
    .filter(Boolean)
    .join("\n");
  return {
    ...bookletDraft,
    title: sanitizeTitleFieldForExport(bookletDraft.title, combinedSupport, language),
    sections: (bookletDraft.sections || []).map((section, index) => {
      const supportSection = findMatchingSupportSection(section, noteSections, index);
      const supportText = [
        supportSection ? buildSectionSupportText(supportSection) : "",
        cleanBlockText(options.globalSupportText, 24_000),
      ]
        .filter(Boolean)
        .join("\n") || combinedSupport;
      return {
        ...section,
        heading: stripLeadingTitlePunctuation(
          rewriteKnownRiskyReferencesForExport(stripRiskyNarrativeGlosses(section.heading, language), supportText, language),
        ),
        intro: sanitizeSectionFieldForExport(section.intro, supportText, language),
        conceptNote: sanitizeSectionFieldForExport(section.conceptNote, supportText, language),
        claims: cleanClaimListItems((section.claims || []).map((item) => sanitizeSectionFieldForExport(item, supportText, language))),
        why: cleanClaimListItems((section.why || []).map((item) => sanitizeSectionFieldForExport(item, supportText, language))),
        butAlso: cleanClaimListItems((section.butAlso || []).map((item) => sanitizeSectionFieldForExport(item, supportText, language))),
      };
    }),
  };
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
  const compact = rawText.replace(/[，,。.!！？?、\s]/gu, "");
  if (/^(?:是|对|嗯|啊|哦|好){3,}$/u.test(compact)) {
    return true;
  }
  return false;
}

function sanitizeDialogueTurnsForExport(turns, { maxItems = 4, allowGenericSpeakers = false } = {}) {
  let sanitized = (turns || [])
    .map((turn) => {
      const speaker = cleanLine(turn?.speaker, 24);
      const text = cleanDialogueTurnText(turn?.text, 280);
      const timestamp = cleanLine(turn?.timestamp, 24);
      if (!text || (!allowGenericSpeakers && isGenericSpeakerLabelValue(speaker))) {
        return null;
      }
      return {
        speaker,
        text,
        ...(timestamp ? { timestamp } : {}),
      };
    })
    .filter((turn) => turn?.speaker && turn?.text);

  while (sanitized.length >= 3 && isLikelyNoisyDialogueLeadTurn(sanitized[0])) {
    sanitized = sanitized.slice(1);
  }

  return sanitized.slice(0, maxItems);
}

function isLikelyLowSignalDialogueText(text) {
  const raw = cleanLine(text, 280);
  if (!raw) {
    return true;
  }
  const compact = raw.replace(/[，,。.!！？?、\s]/gu, "");
  if (/^(?:是|对|嗯|啊|哦|好){2,}$/u.test(compact)) {
    return true;
  }
  if (/^(?:我同意|对啊|对呀|是啊|是呀|没错|确实|对对对|是是是|ok|okay|yes|yeah)$/iu.test(compact)) {
    return true;
  }
  return false;
}

function isLikelyReactionOnlyDialogueText(text) {
  const raw = cleanLine(text, 280);
  if (!raw) {
    return true;
  }
  const compact = raw.replace(/\s+/g, "");
  if (/^(?:你觉得(?:怎么样|呢)?|你怎么看(?:呢)?|你有哭吗|你还记得.*吗|是吗|对吗|然后呢|真的吗|还有吗)[。！？?？]*$/u.test(compact)) {
    return true;
  }
  if (
    compact.length <= 34 &&
    /(?:我们哭了|我哭了|我没有哭|太美了|我挺喜欢|我很喜欢|还可以|一般吧?|怪怪的|有意思|充满期待|只有最后两集了|没有生活的奔头|生命可以终止)/u.test(compact) &&
    !/(?:因为|但是|不过|其实|如果|只是|而且|所以|问题|改编|角色|结构|结局|电影|小说|主题|关系|隐喻)/u.test(compact)
  ) {
    return true;
  }
  return false;
}

function isSubstantiveDialogueTurn(turn) {
  const text = cleanDialogueTurnText(turn?.text, 280);
  if (!text || isLikelyLowSignalDialogueText(text) || isLikelyReactionOnlyDialogueText(text)) {
    return false;
  }
  if (text.length >= 10) {
    return true;
  }
  return /[?？]|因为|所以|但是|不过|其实|如果|只是|而且|比如|就是|并且|改变|不同意|觉得|问题|名字|故事|角色|电影|小说|改编|then|but|because|however|for example/i.test(text);
}

function isLikelyLowSignalQuoteText(text) {
  const raw = cleanLine(text, 280);
  if (!raw) {
    return true;
  }
  const compact = raw.replace(/[，,。.!！？?、\s]/gu, "");
  if (isLikelyLowSignalDialogueText(raw) || isLikelyReactionOnlyDialogueText(raw)) {
    return true;
  }
  if (/^(?:哈哈+|呵呵+|哇+|哦+|啊+|嗯+|欸+|诶+)+$/u.test(compact)) {
    return true;
  }
  if (
    compact.length <= 28 &&
    /^(?:我们哭了(?:我们哭了)?|我哭了|我没有哭|我同意|对我来说是(?:他)?(?:故意)?煽情的?|只有最后两集了|没有生活的奔头了?|生命可以终止了?|还可以|一般吧?)$/u.test(compact)
  ) {
    return true;
  }
  return false;
}

function isLikelyIntroSelfIdentificationQuoteText(text) {
  const raw = cleanLine(text, 320);
  if (!raw) {
    return true;
  }
  const startsLikeShowIntro =
    /^(?:嗨大家好|大家好|哈喽大家好|hello(?: everyone)?|hi(?: everyone)?|欢迎收听|欢迎来到)/iu.test(raw) ||
    /^(?:我是|我叫)[A-Za-z\u4e00-\u9fa5·]{1,24}[，,。.!！？?]/u.test(raw);
  const containsIntroCue =
    /(?:欢迎收听|欢迎来到|我是|我叫|我又来|今天我们(?:要)?来|本期我们(?:要)?来|这期我们(?:要)?来|这一期我们(?:要)?来|本期节目|这一期节目|这期节目)/u.test(raw);
  const containsShowPackaging =
    /(?:节目是由|联合呈现|赞助|品牌|小宇宙|播客|读书|一起读书|本期要来读)/u.test(raw);
  if (startsLikeShowIntro && containsIntroCue) {
    return true;
  }
  if ((startsLikeShowIntro || containsIntroCue) && containsShowPackaging) {
    return true;
  }
  return false;
}

function isSubstantiveQuoteEntry(entry) {
  const text = cleanLine(entry?.text, 280);
  if (!text || isLikelyLowSignalQuoteText(text) || isLikelyIntroSelfIdentificationQuoteText(text)) {
    return false;
  }
  if (text.length >= 14) {
    return true;
  }
  return /因为|所以|但是|不过|其实|如果|只是|而且|问题|改编|角色|结构|结局|电影|小说|主题|关系|隐喻|创作|历史|创伤|欲望|权力|身份|政治|艺术|情感|暴力|自由|羞耻|痛苦|命运|爱情|伦理|guilty pleasure/i.test(text);
}

function normalizeQuoteRecoveryKey(text) {
  return cleanLine(text, 320).replace(/[“”"'‘’（）()【】\[\]《》<>\s，,。.!！？?、；;：:]/gu, "");
}

function addQuoteSpeakerRecoveryCandidate(index, entry) {
  const speaker = cleanLine(entry?.speaker, 24);
  const text = cleanLine(entry?.text, 280);
  if (!speaker || !text) {
    return;
  }
  const key = normalizeQuoteRecoveryKey(text);
  if (!key) {
    return;
  }
  const current = index.get(key);
  if (!current) {
    index.set(key, speaker);
    return;
  }
  if (current !== speaker) {
    index.set(key, "");
  }
}

function buildQuoteSpeakerRecoveryIndex(section = {}, supportSection = null) {
  const index = new Map();
  for (const entry of section?.quotes || []) {
    addQuoteSpeakerRecoveryCandidate(index, entry);
  }
  for (const entry of supportSection?.sparks || []) {
    addQuoteSpeakerRecoveryCandidate(index, entry);
  }
  for (const entry of supportSection?.quotes || []) {
    addQuoteSpeakerRecoveryCandidate(index, entry);
  }
  for (const window of section?.dialogue_windows || []) {
    for (const turn of window?.turns || []) {
      addQuoteSpeakerRecoveryCandidate(index, turn);
    }
  }
  for (const window of supportSection?.dialogue_windows || []) {
    for (const turn of window?.turns || []) {
      addQuoteSpeakerRecoveryCandidate(index, turn);
    }
  }
  return index;
}

function hydrateSectionQuotesForExport(section = {}, supportSection = null) {
  const recoveryIndex = buildQuoteSpeakerRecoveryIndex(section, supportSection);
  return (section?.quotes || []).map((entry) => {
    if (!entry || typeof entry !== "object" || cleanLine(entry?.speaker, 24)) {
      return entry;
    }
    const key = normalizeQuoteRecoveryKey(entry?.text);
    const recoveredSpeaker = recoveryIndex.get(key);
    if (!key || !recoveredSpeaker) {
      return entry;
    }
    return {
      ...entry,
      speaker: recoveredSpeaker,
      speaker_recovered: true,
    };
  });
}

function filterQuotesForExport(entries, maxItems = 3, options = {}) {
  const allowGenericSpeakers = options?.allowGenericSpeakers === true;
  const seenQuoteKeys = options?.seenQuoteKeys instanceof Set ? options.seenQuoteKeys : null;
  const filtered = [];
  const localSeenQuoteKeys = new Set();
  for (const entry of entries || []) {
    const rawSpeaker = cleanLine(entry?.speaker, 24);
    const recoveredSpeaker = entry?.speaker_recovered === true;
    const text = cleanLine(entry?.text, 280);
    if (!text) {
      continue;
    }
    const speaker =
      rawSpeaker && (!isGenericSpeakerLabelValue(rawSpeaker) || allowGenericSpeakers || recoveredSpeaker)
        ? rawSpeaker
        : "";
    if (!speaker) {
      continue;
    }
    if (!isSubstantiveQuoteEntry({ speaker, text })) {
      continue;
    }
    const quoteKey = normalizeQuoteRecoveryKey(text);
    if (quoteKey && (localSeenQuoteKeys.has(quoteKey) || seenQuoteKeys?.has(quoteKey))) {
      continue;
    }
    filtered.push({ ...(speaker ? { speaker } : {}), text });
    if (quoteKey) {
      localSeenQuoteKeys.add(quoteKey);
      seenQuoteKeys?.add(quoteKey);
    }
    if (filtered.length >= maxItems) {
      break;
    }
  }
  return filtered;
}

function applyQuoteFloorForExport(bookletDraft, workingNotes) {
  if (!bookletDraft?.sections?.length) {
    return bookletDraft;
  }
  const noteSections = workingNotes?.sections || [];
  const seenQuoteKeys = new Set();
  return {
    ...bookletDraft,
    sections: (bookletDraft.sections || []).map((section, index) => {
      const supportSection = findMatchingSupportSection(section, noteSections, index);
      const hydratedQuotes = hydrateSectionQuotesForExport(section, supportSection);
      const primaryQuotes = filterQuotesForExport(hydratedQuotes, 3, { seenQuoteKeys });
      if (primaryQuotes.length) {
        return { ...section, quotes: primaryQuotes };
      }
      const fallbackCandidates = [
        ...hydratedQuotes,
        ...(supportSection?.sparks || []),
        ...(supportSection?.quotes || []),
      ];
      if (!fallbackCandidates.length) {
        return { ...section };
      }
      const fallbackQuotes = filterQuotesForExport(fallbackCandidates, 2, {
        allowGenericSpeakers: true,
        seenQuoteKeys,
      });
      if (!fallbackQuotes.length) {
        return { ...section, quotes: [] };
      }
      return { ...section, quotes: fallbackQuotes };
    }),
  };
}

function refreshBookletDraftBodies(bookletDraft) {
  if (!bookletDraft?.sections?.length) {
    return bookletDraft;
  }
  return {
    ...bookletDraft,
    sections: (bookletDraft.sections || []).map((section) => ({
      ...section,
      body: composeDraftSectionBody(section),
    })),
  };
}

function buildSubstantiveSpeakerContributionMap(turns) {
  const contributions = new Map();
  for (const turn of turns || []) {
    if (!isSubstantiveDialogueTurn(turn)) {
      continue;
    }
    const speaker = normalizeSpeakerLabel(turn?.speaker);
    const text = cleanDialogueTurnText(turn?.text, 280);
    if (!speaker || !text) {
      continue;
    }
    contributions.set(speaker, (contributions.get(speaker) || 0) + text.length);
  }
  return contributions;
}

function pruneWeakDialogueTurns(turns, { maxItems = 4, allowGenericSpeakers = false } = {}) {
  const cleaned = sanitizeDialogueTurnsForExport(turns, { maxItems, allowGenericSpeakers });
  if (!cleaned.length) {
    return [];
  }
  const substantive = cleaned.filter((turn) => isSubstantiveDialogueTurn(turn));
  const speakerCount = new Set(substantive.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean)).size;
  if (substantive.length >= 2 && speakerCount >= 2) {
    return substantive.slice(0, maxItems);
  }
  return cleaned;
}

function passesFinalDialogueGate(turns, { allowGenericSpeakers = false } = {}) {
  const filtered = pruneWeakDialogueTurns(turns, { maxItems: 4, allowGenericSpeakers });
  const fallbackTurns = (turns || [])
    .map((turn) => {
      const speaker = cleanLine(turn?.speaker, 24);
      const text = cleanDialogueTurnText(turn?.text, 280);
      const timestamp = cleanLine(turn?.timestamp, 24);
      if (!speaker || !text) {
        return null;
      }
      return {
        speaker,
        text,
        ...(timestamp ? { timestamp } : {}),
      };
    })
    .filter(Boolean)
    .slice(0, 4);
  const candidateTurns = filtered.length >= 2 ? filtered : fallbackTurns;
  const distinctSpeakers = new Set(candidateTurns.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean));
  if (filtered.length < 2 || distinctSpeakers.size < 2) {
    if (candidateTurns.length < 2 || distinctSpeakers.size < 2) {
      return false;
    }
  }
  const substantive = candidateTurns.filter((turn) => isSubstantiveDialogueTurn(turn));
  const substantiveSpeakers = new Set(substantive.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean));
  const combinedLength = substantive.reduce((sum, turn) => sum + cleanLine(turn.text, 280).length, 0);
  const contributions = buildSubstantiveSpeakerContributionMap(candidateTurns);
  const speakersWithRealContribution = [...contributions.values()].filter((value) => value >= 10).length;
  return substantive.length >= 2 && substantiveSpeakers.size >= 2 && combinedLength >= 20 && speakersWithRealContribution >= 2;
}

function passesDialogueFloorGate(turns, { allowGenericSpeakers = false } = {}) {
  const cleaned = sanitizeDialogueTurnsForExport(turns, { maxItems: 4, allowGenericSpeakers });
  if (cleaned.length < 2) {
    return false;
  }
  const usable = cleaned.filter(
    (turn) =>
      !isLikelyLowSignalDialogueText(turn.text) &&
      !isLikelyReactionOnlyDialogueText(turn.text),
  );
  const candidateTurns = usable.length >= 2 ? usable : cleaned;
  const distinctSpeakers = new Set(candidateTurns.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean));
  if (distinctSpeakers.size < 2) {
    return false;
  }
  const contributions = new Map();
  let combinedLength = 0;
  for (const turn of candidateTurns) {
    const speaker = normalizeSpeakerLabel(turn.speaker);
    const text = cleanDialogueTurnText(turn.text, 280);
    if (!speaker || !text) {
      continue;
    }
    const length = text.length;
    combinedLength += length;
    contributions.set(speaker, (contributions.get(speaker) || 0) + length);
  }
  const speakersWithContribution = [...contributions.values()].filter((value) => value >= 8).length;
  return combinedLength >= 24 && speakersWithContribution >= 2;
}

function choosePreferredDialogueTurnsForExport(turns, maxItems = 4, { allowGenericSpeakers = false } = {}) {
  const namedOnly = pruneWeakDialogueTurns(turns, { maxItems, allowGenericSpeakers });
  const distinctNamedSpeakers = new Set(namedOnly.map((turn) => normalizeSpeakerLabel(turn.speaker)).filter(Boolean));
  const substantiveContributions = buildSubstantiveSpeakerContributionMap(namedOnly);
  const speakersWithRealContribution = [...substantiveContributions.values()].filter((value) => value >= 10).length;
  if (namedOnly.length >= 2 && distinctNamedSpeakers.size >= 2 && speakersWithRealContribution >= 2) {
    return namedOnly;
  }
  return (turns || [])
    .map((turn) => {
      const speaker = cleanLine(turn?.speaker, 24);
      const text = cleanDialogueTurnText(turn?.text, 280);
      const timestamp = cleanLine(turn?.timestamp, 24);
      if (!speaker || !text) {
        return null;
      }
      return {
        speaker,
        text,
        ...(timestamp ? { timestamp } : {}),
      };
    })
    .filter(Boolean)
    .slice(0, maxItems);
}

function canonicalizeDialogueWindowText(window) {
  return cleanLine(
    (window?.turns || [])
      .map((turn) => cleanDialogueTurnText(formatSpeakerText(turn), 280))
      .filter(Boolean)
      .join(" "),
    1200,
  )
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function computeDialogueWindowOverlap(leftWindow, rightWindow) {
  const left = canonicalizeDialogueWindowText(leftWindow);
  const right = canonicalizeDialogueWindowText(rightWindow);
  if (!left || !right) {
    return 0;
  }
  if (left.includes(right) || right.includes(left)) {
    return 1;
  }
  const leftTokens = left.split(/\s+/).filter(Boolean);
  const rightTokens = right.split(/\s+/).filter(Boolean);
  if (!leftTokens.length || !rightTokens.length) {
    return 0;
  }
  const leftSet = new Set(leftTokens);
  const rightSet = new Set(rightTokens);
  let overlap = 0;
  for (const token of leftSet) {
    if (rightSet.has(token)) {
      overlap += 1;
    }
  }
  return overlap / Math.min(leftSet.size, rightSet.size);
}

function countDialogueSpeakerSwitches(turns) {
  let previous = "";
  let switches = 0;
  for (const turn of turns || []) {
    const current = normalizeSpeakerLabel(turn?.speaker);
    if (!current) {
      continue;
    }
    if (previous && current !== previous) {
      switches += 1;
    }
    previous = current;
  }
  return switches;
}

function scoreDialogueWindowForExport(window) {
  const turns = window?.turns || [];
  const substantiveTurns = turns.filter((turn) => isSubstantiveDialogueTurn(turn)).length;
  const distinctSpeakers = new Set(turns.map((turn) => normalizeSpeakerLabel(turn?.speaker)).filter(Boolean)).size;
  const switches = countDialogueSpeakerSwitches(turns);
  const totalLength = turns.reduce((sum, turn) => sum + cleanLine(turn?.text, 280).length, 0);
  return substantiveTurns * 10 + distinctSpeakers * 6 + switches * 4 + Math.min(totalLength, 320) / 80;
}

function keepNonOverlappingDialogueWindows(windows, maxItems = 3) {
  const kept = [];
  for (const window of windows || []) {
    const overlapIndex = kept.findIndex((existing) => computeDialogueWindowOverlap(existing, window) >= 0.7);
    if (overlapIndex === -1) {
      kept.push(window);
      continue;
    }
    if (scoreDialogueWindowForExport(window) > scoreDialogueWindowForExport(kept[overlapIndex])) {
      kept[overlapIndex] = window;
    }
  }
  return kept.slice(0, maxItems);
}

function trimDialogueLeadIn(text) {
  const raw = String(text || "").trim();
  if (!raw) {
    return "";
  }
  const matches = [...raw.matchAll(/([A-Za-z\u4e00-\u9fa5·]{1,24})[：:]/g)];
  if (matches.length < 2 || matches[0]?.index == null || matches[0].index <= 0) {
    return raw;
  }
  const leadIn = raw.slice(0, matches[0].index).trim();
  if (leadIn.length > 32) {
    return raw;
  }
  return raw.slice(matches[0].index).trim();
}

function buildCanonicalSpeakerRegistry({ titleCandidates = {}, normalizedTranscript = null } = {}) {
  const registry = new Map();
  const register = (name) => {
    const candidate = cleanLine(name, 24);
    const normalized = normalizeSpeakerLabel(candidate);
    if (!candidate || !normalized || registry.has(normalized) || !isLikelySpeakerName(candidate)) {
      return;
    }
    registry.set(normalized, candidate);
  };

  for (const value of Object.values(titleCandidates || {})) {
    for (const name of extractGuestNamesFromTitle(value)) {
      register(name);
    }
  }

  for (const entry of normalizedTranscript?.speakerRegistry || []) {
    register(entry?.canonical_name);
  }

  for (const segment of normalizedTranscript?.segments || []) {
    register(segment?.speaker);
  }

  return registry;
}

function inferSpeakerSlotOverrides({ sourceParticipants = [], normalizedTranscript = null, requireStrongEvidence = false } = {}) {
  const sourceNames = dedupeParticipantNames(sourceParticipants, { sourceBacked: true });
  if (!sourceNames.length) {
    return new Map();
  }
  const sourceText = buildNormalizedTranscriptText(normalizedTranscript);
  const hasStrongEvidence = (name) => countStrongSpeakerNameMentions(sourceText, name) > 0;
  const registryEntries = normalizedTranscript?.speakerRegistry || [];
  const registrySlots = new Set(
    registryEntries
      .map((entry) => normalizeSpeakerLabel(entry?.speaker_slot))
      .filter(Boolean),
  );
  if (registrySlots.size === 1 && sourceNames.length === 1) {
    const onlySlot = [...registrySlots][0];
    const registryName = cleanLine(registryEntries[0]?.canonical_name, 24);
    const sourceName = sourceNames[0];
    if (normalizeSpeakerLabel(registryName) !== normalizeSpeakerLabel(sourceName)) {
      return new Map([[onlySlot, sourceName]]);
    }
  }
  const resolvedNames = dedupeParticipantNames(
    registryEntries
      .map((entry) => cleanLine(entry?.canonical_name, 24))
      .filter((name) => name && !isGenericSpeakerLabelValue(name)),
  );
  const unresolvedSlots = registryEntries
    .filter((entry) => {
      const canonical = cleanLine(entry?.canonical_name, 24);
      const slot = normalizeSpeakerLabel(entry?.speaker_slot);
      return slot && canonical && isGenericSpeakerLabelValue(canonical);
    })
    .map((entry) => normalizeSpeakerLabel(entry?.speaker_slot))
    .filter(Boolean);
  const remainingNames = sourceNames.filter(
    (name) => !resolvedNames.some((resolved) => normalizeSpeakerLabel(resolved) === normalizeSpeakerLabel(name)),
  );
  if (unresolvedSlots.length !== 1 || remainingNames.length !== 1) {
    const slotTextIndex = buildSpeakerSlotTextIndex(normalizedTranscript);
    const overrides = new Map();
    const usedSlots = new Set();
    for (const name of remainingNames) {
      const slotHits = unresolvedSlots.map((slot) => ({
        slot,
        hits: countSelfIntroMentions(slotTextIndex.get(slot) || "", name),
      }));
      const sorted = slotHits.sort((left, right) => right.hits - left.hits);
      if (!sorted.length) {
        continue;
      }
      const best = sorted[0];
      const runnerUp = sorted[1];
      if (best.hits < 1) {
        continue;
      }
      if (runnerUp && runnerUp.hits > 0) {
        continue;
      }
      if (usedSlots.has(best.slot)) {
        continue;
      }
      usedSlots.add(best.slot);
      overrides.set(best.slot, name);
    }
    if (overrides.size) {
      return overrides;
    }
    if (remainingNames.length === 1 && unresolvedSlots.length >= 2) {
      if (requireStrongEvidence && !hasStrongEvidence(remainingNames[0])) {
        return new Map();
      }
      const hostSlot = detectHostSlotFromTranscript(normalizedTranscript, unresolvedSlots);
      if (hostSlot) {
        const targetSlots = unresolvedSlots.filter((slot) => slot !== hostSlot);
        if (targetSlots.length === 1) {
          return new Map([[targetSlots[0], remainingNames[0]]]);
        }
      }
    }
    return new Map();
  }
  if (requireStrongEvidence) {
    const slotTextIndex = buildSpeakerSlotTextIndex(normalizedTranscript);
    const selfIntroHits = countSelfIntroMentions(slotTextIndex.get(unresolvedSlots[0]) || "", remainingNames[0]);
    if (selfIntroHits < 1 && !hasStrongEvidence(remainingNames[0])) {
      return new Map();
    }
  }
  return new Map([[unresolvedSlots[0], remainingNames[0]]]);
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

function looksLikeCanonicalShortNameVariant(candidate, canonical) {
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

function scoreCanonicalSpeakerName(name, { titleText = "", sourceText = "", targetText = "", registry = new Map() } = {}) {
  const candidate = cleanLine(name, 24);
  if (!candidate) {
    return -1;
  }
  let score = 0;
  const titleHits = countLiteralOccurrences(titleText, candidate);
  const registryBacked = [...(registry?.values() || [])].some((value) => cleanLine(value, 24) === candidate);
  const strongMentions = countStrongSpeakerNameMentions(sourceText, candidate);
  const literalHits = countLiteralOccurrences(sourceText, candidate);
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

function buildFinalSpeakerAliasMap(
  registry,
  targetValue,
  { titleText = "", sourceText = "", expectedSpeakerCount = 0, speakerRegistry = [], slotOverrides = new Map() } = {},
) {
  const canonicalNames = dedupeSpeakerNames([
    ...(speakerRegistry || []).map((entry) => cleanLine(entry?.canonical_name, 24)),
    ...[...(registry?.values() || [])],
  ]);
  const targetText = JSON.stringify(targetValue || {});
  const inferredCandidates = [];
  for (const canonical of canonicalNames) {
    if (!isShortChineseSpeakerName(canonical)) {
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
  const speakerRegistryBySlot = new Map();
  for (const entry of speakerRegistry || []) {
    const slot = cleanLine(entry?.speaker_slot, 24);
    const canonical = cleanLine(entry?.canonical_name, 24);
    if (slot && canonical) {
      speakerRegistryBySlot.set(slot, canonical);
    }
  }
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
  for (const [slot, canonical] of slotOverrides || []) {
    const normalizedSlot = normalizeSpeakerLabel(slot);
    const cleanedCanonical = cleanLine(canonical, 24);
    if (normalizedSlot && cleanedCanonical && !isClearlyNonNameAliasCandidate(cleanedCanonical)) {
      aliasMap.set(normalizedSlot, cleanedCanonical);
      aliasMap.set(cleanLine(slot, 24), cleanedCanonical);
      const registryName = speakerRegistryBySlot.get(cleanLine(slot, 24));
      if (registryName && normalizeSpeakerLabel(registryName) !== normalizeSpeakerLabel(cleanedCanonical)) {
        aliasMap.set(registryName, cleanedCanonical);
        aliasMap.set(normalizeSpeakerLabel(registryName), cleanedCanonical);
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
      if (!canonical || candidate === canonical) {
        continue;
      }
      if (looksLikeCanonicalShortNameVariant(candidate, canonical)) {
        const strongCandidateMentions = countStrongSpeakerNameMentions(sourceText, candidate);
        const targetSpeakerMentions = countSpeakerLikeNameMentions(targetText, candidate);
        const explicitAlias = (speakerRegistry || []).some((entry) => (entry?.aliases || []).includes(candidate));
        if (!explicitAlias && strongCandidateMentions === 0 && targetSpeakerMentions === 0) {
          continue;
        }
        const canonicalScore = scoreCanonicalSpeakerName(canonical, { titleText, sourceText, targetText, registry });
        const candidateScore = scoreCanonicalSpeakerName(candidate, { titleText, sourceText, targetText, registry });
        const canonicalIsTrusted = trustedCanonicalNames.has(cleanLine(canonical, 24));
        const candidateIsTrusted = trustedCanonicalNames.has(cleanLine(candidate, 24));
        if ((needsAliasCollapse || (canonicalIsTrusted && !candidateIsTrusted)) && canonicalScore >= candidateScore) {
          aliasMap.set(candidate, canonical);
        }
        continue;
      }
      if (!isShortChineseSpeakerName(canonical) || candidate.length !== canonical.length || candidate.length < 2 || !needsAliasCollapse) {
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

function mergeAliasMaps(...maps) {
  const merged = new Map();
  for (const map of maps) {
    for (const [alias, canonical] of map || []) {
      if (alias && canonical) {
        merged.set(alias, canonical);
      }
    }
  }
  return flattenSpeakerAliasMap(merged);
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

function canonicalizeSpeakerTextEntries(entries, aliasMap) {
  return (entries || []).map((entry) => {
    if (typeof entry === "string") {
      return canonicalizeNamesInText(entry, aliasMap);
    }
    return {
      ...(entry?.speaker ? { speaker: canonicalizeNamesInText(entry.speaker, aliasMap) } : {}),
      ...(entry?.text ? { text: canonicalizeNamesInText(entry.text, aliasMap) } : {}),
      ...(entry?.timestamp ? { timestamp: cleanLine(entry.timestamp, 24) } : {}),
    };
  });
}

function canonicalizeDialogueWindowRefs(entries, aliasMap) {
  return (entries || []).map((entry) => ({
    ...entry,
    why: canonicalizeNamesInText(entry?.why, aliasMap),
    preview: canonicalizeNamesInText(entry?.preview, aliasMap),
    turns: canonicalizeSpeakerTextEntries(entry?.turns, aliasMap),
  }));
}

function collectExplicitNamesFromEntries(entries = []) {
  const names = new Set();
  for (const entry of entries || []) {
    if (!entry) {
      continue;
    }
    if (typeof entry === "string") {
      continue;
    }
    const speaker = cleanLine(entry?.speaker, 24);
    if (speaker && !isGenericSpeakerLabelValue(speaker)) {
      names.add(speaker);
    }
  }
  return [...names];
}

function buildPerSectionDialogueAliasMap(section = {}, normalizedTranscript = null) {
  const sectionNames = collectExplicitNamesFromEntries(section?.quotes || []);
  if (!sectionNames.length) {
    return new Map();
  }
  const slotMap = buildConfidentSlotNameMap(normalizedTranscript, sectionNames);
  if (!slotMap.size) {
    return new Map();
  }
  return new Map(slotMap);
}

function normalizeDialogueWindowId(input) {
  const candidate = cleanLine(input, 24).toLowerCase();
  return /^(?:[a-z0-9]{1,6}_)?dw_\d{2,}$/i.test(candidate) ? candidate : "";
}

function readDialogueTurnsForExport(input, maxItems = 4) {
  if (!Array.isArray(input)) {
    return [];
  }
  const turns = [];
  for (const item of input) {
    const speaker = cleanLine(item?.speaker, 40);
    const text = cleanLine(item?.text, 280);
    const timestamp = cleanLine(item?.timestamp, 24);
    if (!text) {
      continue;
    }
    turns.push({
      ...(speaker ? { speaker } : {}),
      ...(timestamp ? { timestamp } : {}),
      text,
    });
    if (turns.length >= maxItems) {
      break;
    }
  }
  return turns;
}

function buildDialogueWindowLookupForExport(normalizedTranscript = null) {
  const lookup = new Map();
  for (const entry of normalizedTranscript?.dialogueWindows || []) {
    const windowId = normalizeDialogueWindowId(entry?.window_id);
    if (windowId) {
      lookup.set(windowId, entry);
    }
  }
  return lookup;
}

function materializeDialogueWindowsForExport(section, dialogueWindowLookup, aliasMap, options = {}) {
  const ids = [];
  const seen = new Set();
  for (const candidate of section?.dialogue_window_ids || []) {
    const windowId = normalizeDialogueWindowId(candidate);
    if (windowId && !seen.has(windowId)) {
      seen.add(windowId);
      ids.push(windowId);
    }
  }
  for (const entry of section?.dialogue_windows || []) {
    const windowId = normalizeDialogueWindowId(entry?.window_id);
    if (windowId && !seen.has(windowId)) {
      seen.add(windowId);
      ids.push(windowId);
    }
  }

  const refsById = new Map(
    (section?.dialogue_windows || [])
      .map((entry) => [normalizeDialogueWindowId(entry?.window_id), entry])
      .filter(([windowId]) => Boolean(windowId)),
  );

  const windows = [];
  for (const windowId of ids) {
    const ref = refsById.get(windowId);
    const source = dialogueWindowLookup.get(windowId);
    const rawTurns = source
      ? (source.cleaned_turns || []).map((turn) => ({
          ...(turn?.speaker ? { speaker: turn.speaker } : {}),
          ...(turn?.timestamp ? { timestamp: cleanLine(turn.timestamp, 24) } : {}),
          text: cleanLine(turn?.text, 280),
        }))
      : readDialogueTurnsForExport(ref?.turns || ref?.cleaned_turns, 4);
    let canonicalTurns = canonicalizeSpeakerTextEntries(rawTurns, aliasMap);
    if (options?.sectionAliasMap?.size) {
      canonicalTurns = canonicalizeSpeakerTextEntries(canonicalTurns, options.sectionAliasMap);
    }
    const distinctNamedSpeakers = new Set(
      canonicalTurns
        .map((turn) => cleanLine(turn?.speaker, 24))
        .filter((speaker) => speaker && !isGenericSpeakerLabelValue(speaker))
        .map((speaker) => normalizeSpeakerLabel(speaker)),
    );
    const allowGenericSpeakers =
      options?.allowGenericSpeakers === true ||
      (canonicalTurns.length > 0 && distinctNamedSpeakers.size < 2);
    const turns = choosePreferredDialogueTurnsForExport(canonicalTurns, 4, { allowGenericSpeakers });
    const allowLooseGate = options?.allowLooseGate === true;
    const passesGate =
      passesFinalDialogueGate(turns, { allowGenericSpeakers }) ||
      (allowLooseGate && passesDialogueFloorGate(turns, { allowGenericSpeakers }));
    if (!turns.length || !passesGate) {
      continue;
    }
    windows.push({
      window_id: windowId,
      why: canonicalizeNamesInText(ref?.why, aliasMap),
      speaker_slots: source
        ? [...(source.speaker_slots || [])]
        : (ref?.speaker_slots || []).map((value) => cleanLine(value, 40)).filter(Boolean).slice(0, 4),
      segment_range: source
        ? [...(source.segment_range || [])]
        : (ref?.segment_range || []).slice(0, 2).map((value) => Number(value) || 0),
      turns,
      preview: canonicalizeNamesInText(
        ref?.preview || source?.preview || turns.map((turn) => formatSpeakerText(turn)).join(" "),
        aliasMap,
      ),
    });
  }
  return keepNonOverlappingDialogueWindows(windows, 3);
}

function materializeDialogueEntriesForExport(dialogueWindows, maxItems = 3) {
  const entries = [];
  for (const window of dialogueWindows || []) {
    const text = trimDialogueLeadIn(choosePreferredDialogueTurnsForExport(window.turns || [], 4).map((turn) => formatSpeakerText(turn)).join(" "));
    if (!text) {
      continue;
    }
    entries.push({ text, source_window_id: window.window_id });
    if (entries.length >= maxItems) {
      break;
    }
  }
  return entries;
}

function groundWorkingNotesDialogueForExport(workingNotes, dialogueWindowLookup, aliasMap, normalizedTranscript = null) {
  if (!workingNotes?.sections?.length) {
    return workingNotes;
  }
  const availableWindows = [...dialogueWindowLookup.values()];
  const usedWindowIds = new Set();
  return {
    ...workingNotes,
    sections: (workingNotes.sections || []).map((section) => {
      const { dialogue: _legacyDialogue, dialogue_windows: _legacyDialogueWindows, ...baseSection } = section;
      const sectionAliasMap = buildPerSectionDialogueAliasMap(section, normalizedTranscript);
      let dialogueWindows = materializeDialogueWindowsForExport(section, dialogueWindowLookup, aliasMap, { sectionAliasMap });
      if (!dialogueWindows.length && availableWindows.length) {
        const fallbackIds = selectDialogueWindowIdsForSection(section, availableWindows, usedWindowIds, DIALOGUE_FLOOR_MAX_WINDOWS);
        if (fallbackIds.length) {
          const fallbackWindows = materializeDialogueWindowsForExport(
            { ...section, dialogue_window_ids: fallbackIds },
            dialogueWindowLookup,
            aliasMap,
            { allowLooseGate: true, sectionAliasMap },
          );
          if (fallbackWindows.length) {
            dialogueWindows = fallbackWindows;
          }
        }
      }
      if (dialogueWindows.length) {
        for (const entry of dialogueWindows) {
          const windowId = normalizeDialogueWindowId(entry?.window_id);
          if (windowId) {
            usedWindowIds.add(windowId);
          }
        }
      }
      const dialogue = materializeDialogueEntriesForExport(dialogueWindows, 3);
      return {
        ...baseSection,
        ...(dialogueWindows.length ? { dialogue_windows: dialogueWindows } : {}),
        ...(dialogue.length ? { dialogue } : {}),
      };
    }),
  };
}

function groundBookletDraftDialogueForExport(bookletDraft, dialogueWindowLookup, aliasMap, normalizedTranscript = null) {
  if (!bookletDraft?.sections?.length) {
    return bookletDraft;
  }
  const availableWindows = [...dialogueWindowLookup.values()];
  const usedWindowIds = new Set();
  return {
    ...bookletDraft,
    sections: (bookletDraft.sections || []).map((section) => {
      const {
        dialogue: _legacyDialogue,
        dialogue_windows: _legacyDialogueWindows,
        dialogue_window_ids: _legacyDialogueWindowIds,
        ...baseSection
      } = section;
      const sectionAliasMap = buildPerSectionDialogueAliasMap(section, normalizedTranscript);
      let dialogueWindows = materializeDialogueWindowsForExport(section, dialogueWindowLookup, aliasMap, { sectionAliasMap });
      if (!dialogueWindows.length && availableWindows.length) {
        const fallbackIds = selectDialogueWindowIdsForSection(section, availableWindows, usedWindowIds, DIALOGUE_FLOOR_MAX_WINDOWS);
        if (fallbackIds.length) {
          const fallbackWindows = materializeDialogueWindowsForExport(
            { ...section, dialogue_window_ids: fallbackIds },
            dialogueWindowLookup,
            aliasMap,
            { allowLooseGate: true, sectionAliasMap },
          );
          if (fallbackWindows.length) {
            dialogueWindows = fallbackWindows;
          }
        }
      }
      if (dialogueWindows.length) {
        for (const entry of dialogueWindows) {
          const windowId = normalizeDialogueWindowId(entry?.window_id);
          if (windowId) {
            usedWindowIds.add(windowId);
          }
        }
      }
      const dialogue = materializeDialogueEntriesForExport(dialogueWindows, 3);
      return {
        ...baseSection,
        ...(dialogueWindows.length ? { dialogue_windows: dialogueWindows } : {}),
        ...(dialogueWindows.length ? { dialogue_window_ids: dialogueWindows.map((entry) => entry.window_id) } : {}),
        ...(dialogue.length ? { dialogue } : {}),
      };
    }),
  };
}

function canonicalizeWorkingNotesForExport(workingNotes, aliasMap) {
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
      evidence: canonicalizeSpeakerTextEntries(section.evidence, aliasMap),
      dialogue_windows: canonicalizeDialogueWindowRefs(section.dialogue_windows, aliasMap),
      dialogue: canonicalizeSpeakerTextEntries(section.dialogue, aliasMap),
      sparks: canonicalizeSpeakerTextEntries(section.sparks, aliasMap),
    })),
  };
}

function canonicalizeBookletDraftForExport(bookletDraft, aliasMap) {
  if (!bookletDraft) {
    return bookletDraft;
  }
  const applyNameMap = (value) => (aliasMap?.size ? canonicalizeNamesInText(value, aliasMap) : String(value || ""));
  const applySpeakerMap = (entries) => (aliasMap?.size ? canonicalizeSpeakerTextEntries(entries, aliasMap) : entries);
  const applyDialogueRefs = (entries) => (aliasMap?.size ? canonicalizeDialogueWindowRefs(entries, aliasMap) : entries);
  return {
    ...bookletDraft,
    title: stripRiskyNarrativeGlosses(applyNameMap(bookletDraft.title)),
    sections: (bookletDraft.sections || []).map((section) => ({
      ...section,
      heading: stripRiskyNarrativeGlosses(applyNameMap(section.heading)),
      intro: stripRiskyNarrativeGlosses(applyNameMap(section.intro)),
      conceptNote: stripRiskyNarrativeGlosses(applyNameMap(section.conceptNote)),
      claims: (section.claims || []).map((item) => stripRiskyNarrativeGlosses(applyNameMap(item))),
      why: (section.why || []).map((item) => stripRiskyNarrativeGlosses(applyNameMap(item))),
      butAlso: (section.butAlso || []).map((item) => stripRiskyNarrativeGlosses(applyNameMap(item))),
      evidence: applySpeakerMap(section.evidence),
      quotes: filterQuotesForExport(applySpeakerMap(section.quotes)),
      dialogue_window_ids: (section.dialogue_window_ids || []).map((item) => normalizeDialogueWindowId(item)).filter(Boolean),
      dialogue_windows: applyDialogueRefs(section.dialogue_windows),
      dialogue: applySpeakerMap(section.dialogue),
      body: stripRiskyNarrativeGlosses(applyNameMap(section.body)),
    })),
  };
}

export function finalizeBookletDraftForExport(params) {
  const titleCandidates = {
    userTitle: params.titleCandidates?.userTitle || "",
    sourceTitle: params.titleCandidates?.sourceTitle || "",
    workingNotesTitle: params.workingNotes?.title || "",
    draftTitle: params.bookletDraft?.title || "",
  };
  const sourceBackedTitleCandidates = buildSourceBackedTitleCandidates({
    titleCandidates: params.titleCandidates,
    sourceImport: params.sourceImport,
  });
  const sourceParticipantCandidates = extractExplicitParticipantNames({
    titleCandidates: sourceBackedTitleCandidates,
    sourceImport: params.sourceImport,
  });
  const alignedSpeakerNames = buildAlignedSourceParticipantNameSet({
    sourceParticipants: sourceParticipantCandidates,
    normalizedTranscript: params.normalizedTranscript,
    shownotesText: params.sourceImport?.shownotesText || "",
  });
  const transcriptFallbackSpeakerNames = buildTranscriptFallbackSpeakerNameSet(
    params.normalizedTranscript,
    alignedSpeakerNames,
  );
  const slotFallbackMap = buildCanonicalSpeakerSlotMap(params.normalizedTranscript);
  const rawFinalTitle = chooseValidatedExportTitle({
    ...titleCandidates,
    sections: params.bookletDraft?.sections || params.workingNotes?.sections || [],
    summary: params.workingNotes?.summary || [],
  });
  const sourceParticipantNames = buildParticipantNamesForExport(params);
  const requireStrongSpeakerEvidence = shouldSuppressParticipantDisplay(sourceParticipantNames, params.normalizedTranscript);
  const registry = buildCanonicalSpeakerRegistry({
    titleCandidates: sourceBackedTitleCandidates,
    normalizedTranscript: params.normalizedTranscript,
  });
  [...sourceParticipantCandidates, ...sourceParticipantNames].forEach((name) => {
    const normalized = normalizeSpeakerLabel(name);
    if (normalized && !registry.has(normalized)) {
      registry.set(normalized, name);
    }
  });
  const sourceParticipantText = dedupeParticipantNames([
    ...sourceParticipantCandidates,
    ...sourceParticipantNames,
  ]);
  const titleText = [
    ...Object.values(titleCandidates).map((item) => cleanLine(item, 120)).filter(Boolean),
    cleanLine(params.sourceImport?.shownotesText, 2_000),
    sourceParticipantText.join("\n"),
  ]
    .filter(Boolean)
    .join("\n");
  const sourceText = buildNormalizedTranscriptText(params.normalizedTranscript);
  const globalSupportText = [titleText, sourceText].filter(Boolean).join("\n");
  const speakerRegistry = params.normalizedTranscript?.speakerRegistry || [];
  let slotOverrides = new Map();
  if (SPEAKER_BASELINE_MODE) {
    slotOverrides = buildBaselineShortFormSlotOverrides({
      sourceParticipants: sourceParticipantCandidates,
      normalizedTranscript: params.normalizedTranscript,
    });
    const pinyinOverrides = buildBaselinePinyinSlotOverrides({
      sourceParticipants: sourceParticipantCandidates,
      normalizedTranscript: params.normalizedTranscript,
    });
    for (const [slot, name] of pinyinOverrides.entries()) {
      if (!slotOverrides.has(slot)) {
        slotOverrides.set(slot, name);
      }
    }
  }
  if (!SPEAKER_BASELINE_MODE) {
    slotOverrides = inferSpeakerSlotOverrides({
      sourceParticipants: sourceParticipantCandidates,
      normalizedTranscript: params.normalizedTranscript,
      requireStrongEvidence: requireStrongSpeakerEvidence,
    });
    if (requireStrongSpeakerEvidence && sourceParticipantCandidates.length) {
      const relaxedOverrides = inferSpeakerSlotOverrides({
        sourceParticipants: sourceParticipantCandidates,
        normalizedTranscript: params.normalizedTranscript,
        requireStrongEvidence: false,
      });
      if (relaxedOverrides.size) {
        for (const [slot, name] of relaxedOverrides.entries()) {
          if (!slotOverrides.has(slot)) {
            slotOverrides.set(slot, name);
          }
        }
      }
    }
    if (!slotOverrides.size && !requireStrongSpeakerEvidence) {
      const alignmentOverrides = inferSpeakerSlotOverrides({
        sourceParticipants: sourceParticipantNames,
        normalizedTranscript: params.normalizedTranscript,
        requireStrongEvidence: false,
      });
      if (alignmentOverrides.size) {
        slotOverrides = alignmentOverrides;
      }
    }
    if (
      !requireStrongSpeakerEvidence &&
      hasResidualGenericSpeakerSlot(params.normalizedTranscript)
    ) {
      const roleOverrides = buildRoleBasedSlotOverrides({
        normalizedTranscript: params.normalizedTranscript,
        shownotesText: params.sourceImport?.shownotesText || "",
      });
      if (roleOverrides.size) {
        for (const [slot, name] of roleOverrides.entries()) {
          if (!slotOverrides.has(slot)) {
            slotOverrides.set(slot, name);
          }
        }
      }
    }
  }
  const aliasMap = buildFinalSpeakerAliasMap(registry, {
    workingNotes: params.workingNotes,
    bookletDraft: params.bookletDraft,
    finalTitle: rawFinalTitle,
  }, {
    titleText,
    sourceText,
    expectedSpeakerCount: countDistinctSpeakerSlots(params.normalizedTranscript),
    speakerRegistry,
    slotOverrides,
  });
  const finalTitle = canonicalizeNamesInText(rawFinalTitle, aliasMap);
  const dialogueWindowLookup = buildDialogueWindowLookupForExport(params.normalizedTranscript);
  const finalizedWorkingNotes = groundWorkingNotesDialogueForExport(
    canonicalizeWorkingNotesForExport(params.workingNotes, aliasMap),
    dialogueWindowLookup,
    aliasMap,
    params.normalizedTranscript,
  );
  const safeWorkingNotes = sanitizeWorkingNotesForExport(finalizedWorkingNotes, params.language || "zh-CN", { globalSupportText });
  let finalizedDraft = groundBookletDraftDialogueForExport(
    canonicalizeBookletDraftForExport(
      {
        ...params.bookletDraft,
        title: finalTitle,
      },
      aliasMap,
    ),
    dialogueWindowLookup,
    aliasMap,
    params.normalizedTranscript,
  );
  const sanitizedDraft = sanitizeBookletDraftForExport(finalizedDraft, safeWorkingNotes, params.language || "zh-CN", { globalSupportText });
  const quotedDraft = applyQuoteFloorForExport(sanitizedDraft, safeWorkingNotes);
  const singleSpeakerSlotOverrides = buildBaselineSingleSpeakerSlotOverrides({
    sourceParticipants: sourceParticipantCandidates,
    normalizedTranscript: params.normalizedTranscript,
  });
  const residualSourceSlotOverrides = buildBaselineResidualSourceSlotOverrides({
    sourceParticipants: sourceParticipantCandidates,
    normalizedTranscript: params.normalizedTranscript,
  });
  const mergeSlotOverrides = inferSpeakerMergeSlotOverrides({
    normalizedTranscript: params.normalizedTranscript,
    confirmedParticipants: [],
    shownotesText: params.sourceImport?.shownotesText || "",
  });
  const displaySlotOverrides = new Map([
    ...singleSpeakerSlotOverrides.entries(),
    ...residualSourceSlotOverrides.entries(),
    ...mergeSlotOverrides.entries(),
  ]);
  const displayAllowedNames = buildAllowedSpeakerNameSetWithOverrides(alignedSpeakerNames, displaySlotOverrides);
  const speakerSafeDraft = applySpeakerDisplayPolicyToDraft(quotedDraft, {
    allowedNames: displayAllowedNames,
    transcriptFallbackNames: transcriptFallbackSpeakerNames,
    slotFallbackMap,
    slotNameOverrides: displaySlotOverrides,
  });
  finalizedDraft = refreshBookletDraftBodies(speakerSafeDraft);
  let sourceMeta = deriveSourceMetaForExport({
    ...params,
    workingNotes: safeWorkingNotes,
    bookletDraft: finalizedDraft,
  });
  if (SPEAKER_BASELINE_MODE) {
    return {
      title: finalTitle,
      sourceMeta,
      workingNotes: safeWorkingNotes,
      bookletDraft: finalizedDraft,
      validation: {
        title_before: cleanLine(params.bookletDraft?.title, 120) || cleanLine(params.workingNotes?.title, 120) || "",
        title_after: finalTitle,
        canonical_speakers: dedupeSpeakerNames([...registry.values()].map((name) => canonicalizeNamesInText(name, aliasMap))),
        speaker_alias_map: Object.fromEntries(aliasMap),
      },
    };
  }
  const postSourceAlignmentNames = dedupeParticipantNames(
    [...sourceParticipantCandidates, ...(sourceMeta.participantNames || [])],
    { sourceBacked: true },
  );
  const postSourceSlotOverrides = inferSpeakerSlotOverrides({
    sourceParticipants: postSourceAlignmentNames,
    normalizedTranscript: params.normalizedTranscript,
    requireStrongEvidence: requireStrongSpeakerEvidence,
  });
  const nearSpellingOverrides = inferNearSpellingSlotOverrides({
    sourceParticipants: postSourceAlignmentNames,
    normalizedTranscript: params.normalizedTranscript,
    shownotesText: params.sourceImport?.shownotesText || "",
  });
  const mergeOverrides = inferSpeakerMergeSlotOverrides({
    normalizedTranscript: params.normalizedTranscript,
    confirmedParticipants: sourceMeta.participantNames,
    shownotesText: params.sourceImport?.shownotesText || "",
  });
  const combinedPostOverrides = new Map(postSourceSlotOverrides);
  for (const [slot, name] of nearSpellingOverrides.entries()) {
    if (!combinedPostOverrides.has(slot)) {
      combinedPostOverrides.set(slot, name);
    }
  }
  for (const [slot, name] of mergeOverrides.entries()) {
    if (!combinedPostOverrides.has(slot)) {
      combinedPostOverrides.set(slot, name);
    }
  }
  const needsPostSourceRepair =
    combinedPostOverrides.size &&
    [...combinedPostOverrides.entries()].some(([slot, canonical]) => aliasMap.get(slot) !== canonical);
  let finalAliasMap = aliasMap;

  if (needsPostSourceRepair) {
    const postSourceAliasMap = new Map();
    for (const [slot, canonical] of combinedPostOverrides) {
      const normalizedSlot = normalizeSpeakerLabel(slot);
      const cleanedCanonical = cleanLine(canonical, 24);
      if (normalizedSlot && cleanedCanonical) {
        postSourceAliasMap.set(normalizedSlot, cleanedCanonical);
        postSourceAliasMap.set(cleanLine(slot, 24), cleanedCanonical);
      }
    }
    finalAliasMap = mergeAliasMaps(aliasMap, postSourceAliasMap);
    const repairedFinalTitle = canonicalizeNamesInText(rawFinalTitle, finalAliasMap);
    const repairedWorkingNotes = groundWorkingNotesDialogueForExport(
      canonicalizeWorkingNotesForExport(params.workingNotes, finalAliasMap),
      dialogueWindowLookup,
      finalAliasMap,
      params.normalizedTranscript,
    );
    const safeRepairedWorkingNotes = sanitizeWorkingNotesForExport(repairedWorkingNotes, params.language || "zh-CN", { globalSupportText });
    finalizedDraft = groundBookletDraftDialogueForExport(
      canonicalizeBookletDraftForExport(
        {
          ...params.bookletDraft,
          title: repairedFinalTitle,
        },
        finalAliasMap,
      ),
      dialogueWindowLookup,
      finalAliasMap,
      params.normalizedTranscript,
    );
    const repairedSanitizedDraft = sanitizeBookletDraftForExport(finalizedDraft, safeRepairedWorkingNotes, params.language || "zh-CN", { globalSupportText });
    const repairedQuotedDraft = applyQuoteFloorForExport(repairedSanitizedDraft, safeRepairedWorkingNotes);
    const repairedSpeakerSafeDraft = applySpeakerDisplayPolicyToDraft(repairedQuotedDraft, {
      allowedNames: alignedSpeakerNames,
      transcriptFallbackNames: transcriptFallbackSpeakerNames,
      slotFallbackMap,
    });
    finalizedDraft = refreshBookletDraftBodies(repairedSpeakerSafeDraft);
    sourceMeta = deriveSourceMetaForExport({
      ...params,
      workingNotes: safeRepairedWorkingNotes,
      bookletDraft: finalizedDraft,
    });
    return {
      title: repairedFinalTitle,
      sourceMeta,
      workingNotes: safeRepairedWorkingNotes,
      bookletDraft: finalizedDraft,
      validation: {
        title_before: cleanLine(params.bookletDraft?.title, 120) || cleanLine(params.workingNotes?.title, 120) || "",
        title_after: repairedFinalTitle,
        canonical_speakers: dedupeSpeakerNames([...registry.values()].map((name) => canonicalizeNamesInText(name, finalAliasMap))),
        speaker_alias_map: Object.fromEntries(finalAliasMap),
      },
    };
  }

  return {
    title: finalTitle,
    sourceMeta,
    workingNotes: safeWorkingNotes,
    bookletDraft: finalizedDraft,
    validation: {
      title_before: cleanLine(params.bookletDraft?.title, 120) || cleanLine(params.workingNotes?.title, 120) || "",
      title_after: finalTitle,
      canonical_speakers: dedupeSpeakerNames([...registry.values()].map((name) => canonicalizeNamesInText(name, finalAliasMap))),
      speaker_alias_map: Object.fromEntries(finalAliasMap),
    },
  };
}

function buildSourceMetaHtml(sourceMeta, copy) {
  const rows = [];
  if (sourceMeta?.sourceTitle) {
    rows.push(`<div class="source-meta-row"><dt>${escapeXml(copy.sourceTitle)}</dt><dd>${escapeXml(sourceMeta.sourceTitle)}</dd></div>`);
  }
  if (sourceMeta?.canonicalEpisodeUrl) {
    rows.push(
      `<div class="source-meta-row"><dt>${escapeXml(copy.sourceLink)}</dt><dd><a href="${escapeXml(sourceMeta.canonicalEpisodeUrl)}">${escapeXml(sourceMeta.canonicalEpisodeUrl)}</a></dd></div>`,
    );
  }
  if (sourceMeta?.participantNames?.length) {
    rows.push(`<div class="source-meta-row"><dt>${escapeXml(copy.participants)}</dt><dd>${escapeXml(sourceMeta.participantNames.join(", "))}</dd></div>`);
  }
  if (!rows.length) {
    return "";
  }
  const noteHtml = sourceMeta?.speakerConsistencyNote
    ? `<p class="source-meta-note">${escapeXml(sourceMeta.speakerConsistencyNote)}</p>`
    : "";
  return [
    `<div class="section-label">${escapeXml(copy.sourceInfo)}</div>`,
    `<dl class="source-meta">`,
    ...rows,
    `</dl>`,
    noteHtml,
  ].join("");
}

function extractNonGenericDisplayedSpeakerNamesFromDraft(draft) {
  const names = new Set();
  const pushName = (value) => {
    const candidate = cleanLine(value, 24);
    if (!candidate || isGenericSpeakerLabelValue(candidate) || isGenericParticipantLabelValue(candidate)) {
      return;
    }
    names.add(normalizeSpeakerLabel(candidate));
  };
  for (const section of draft?.sections || []) {
    for (const quote of section?.quotes || []) {
      pushName(quote?.speaker);
    }
    for (const dialogue of section?.dialogue || []) {
      const text = typeof dialogue === "string" ? dialogue : dialogue?.text || "";
      for (const match of String(text).matchAll(/([^：\s]{1,24})：/gu)) {
        pushName(match[1]);
      }
    }
    for (const window of section?.dialogue_windows || []) {
      for (const turn of window?.turns || []) {
        pushName(turn?.speaker);
      }
    }
  }
  return names;
}

function draftHasGenericDisplayedSpeakers(draft) {
  const hasGenericSpeaker = (value) => {
    const candidate = cleanLine(value, 24);
    return candidate && (isGenericSpeakerLabelValue(candidate) || isGenericParticipantLabelValue(candidate));
  };
  for (const section of draft?.sections || []) {
    for (const quote of section?.quotes || []) {
      if (hasGenericSpeaker(quote?.speaker)) {
        return true;
      }
    }
    for (const dialogue of section?.dialogue || []) {
      const text = typeof dialogue === "string" ? dialogue : dialogue?.text || "";
      for (const match of String(text).matchAll(/([^：\s]{1,24})：/gu)) {
        if (hasGenericSpeaker(match[1])) {
          return true;
        }
      }
    }
    for (const window of section?.dialogue_windows || []) {
      for (const turn of window?.turns || []) {
        if (hasGenericSpeaker(turn?.speaker)) {
          return true;
        }
      }
    }
  }
  return false;
}

function buildSpeakerConsistencyNoteForSourceMeta(draft, sourceMeta, copy) {
  const participantNames = (sourceMeta?.participantNames || [])
    .map((name) => normalizeSpeakerLabel(name))
    .filter(Boolean);
  if (!participantNames.length) {
    return "";
  }
  const participantSet = new Set(participantNames);
  const displayedSpeakerNames = extractNonGenericDisplayedSpeakerNamesFromDraft(draft);
  const hasMismatch =
    draftHasGenericDisplayedSpeakers(draft) ||
    [...displayedSpeakerNames].some((name) => !participantSet.has(name));
  return hasMismatch ? copy.sourceInfoSpeakerNote : "";
}

function buildIntroBodyHtml(draft, workingNotes, sourceMeta, copy) {
  const summary = Array.isArray(workingNotes?.summary)
    ? workingNotes.summary.map((item) => cleanIntroLine(item)).filter(Boolean).slice(0, 6)
    : [];
  const fallbackParagraphs = (draft.sections || [])
    .map((section) => cleanIntroLine(section.intro))
    .filter(Boolean)
    .slice(0, 2);

  const parts = [`<p class="lead">${escapeXml(draft.title)}</p>`];
  const sourceMetaHtml = buildSourceMetaHtml(
    {
      ...sourceMeta,
      speakerConsistencyNote: buildSpeakerConsistencyNoteForSourceMeta(draft, sourceMeta, copy),
    },
    copy,
  );
  if (sourceMetaHtml) {
    parts.push(sourceMetaHtml);
  }
  if (summary.length) {
    parts.push(`<div class="section-label">${escapeXml(copy.summary)}</div>`);
    parts.push(`<ul class="intro-summary">${summary.map((item) => `<li>${escapeXml(item)}</li>`).join("")}</ul>`);
  } else if (fallbackParagraphs.length) {
    parts.push(`<div class="section-label">${escapeXml(copy.summary)}</div>`);
    parts.push(...fallbackParagraphs.map((paragraph) => `<p class="intro">${escapeXml(paragraph)}</p>`));
  }
  parts.push(`<h3>${escapeXml(copy.contents)}</h3>`);
  parts.push(`<ol>${draft.sections.map((section) => `<li>${escapeXml(section.heading)}</li>`).join("")}</ol>`);
  return parts.join("");
}

export function previewIntroBodyHtmlForExport({
  draft = null,
  workingNotes = null,
  sourceMeta = null,
  language = "zh-CN",
} = {}) {
  return buildIntroBodyHtml(draft || { title: "", sections: [] }, workingNotes || {}, sourceMeta || {}, getEpubCopy(language));
}

function buildChapterFiles(draft, workingNotes, sourceMeta, language) {
  const copy = getEpubCopy(language);
  const sections = draft.sections.map((section, index) => ({
    id: section.id || `section_${index + 1}`,
    fileName: `section_${String(index + 1).padStart(2, "0")}.xhtml`,
    title: section.heading,
    bodyHtml: renderDraftSectionBody(section, copy),
  }));

  return [
    {
      id: "intro",
      fileName: "intro.xhtml",
      title: copy.introTitle,
      bodyHtml: buildIntroBodyHtml(draft, workingNotes, sourceMeta, copy),
    },
    ...sections,
  ];
}

function buildStyles() {
  return [
    "body { font-family: serif; line-height: 1.7; margin: 0 auto; max-width: 42rem; padding: 1.5rem; color: #1f2937; }",
    "h1, h2, h3 { color: #0f172a; line-height: 1.3; }",
    "h2 { margin-top: 0; }",
    ".lead { font-size: 1.05rem; color: #0f172a; }",
    ".section-label { margin: 1rem 0 0.5rem; font-size: 0.8rem; font-weight: 700; color: #0f766e; letter-spacing: 0.02em; }",
    ".source-meta { margin: 0 0 1.2rem; padding: 0.95rem 1rem; border-radius: 0.75rem; background: #f8fafc; border: 1px solid #dbe4f0; }",
    ".source-meta-row { display: grid; grid-template-columns: 5.5rem 1fr; gap: 0.4rem 0.8rem; margin: 0 0 0.55rem; }",
    ".source-meta-row:last-child { margin-bottom: 0; }",
    ".source-meta dt { font-size: 0.82rem; font-weight: 700; color: #334155; }",
    ".source-meta dd { margin: 0; color: #475569; word-break: break-all; }",
    ".source-meta a { color: #0f766e; text-decoration: none; }",
    ".source-meta-note { margin: -0.6rem 0 1.2rem; font-size: 0.88rem; line-height: 1.65; color: #475569; }",
    ".intro { color: #475569; }",
    ".intro-summary { margin-bottom: 1.2rem; }",
    ".concept-note { margin: 0 0 1rem; padding: 0.8rem 0.95rem; border-radius: 0.65rem; background: #f5f3ff; color: #5b21b6; }",
    "p { margin: 0 0 1rem; text-align: justify; }",
    "ul { margin: 0 0 1rem; padding-left: 1.25rem; }",
    "li { margin: 0 0 0.45rem; }",
    ".argument-group { margin: 0 0 1rem; padding: 0.95rem 1rem; border-radius: 0.75rem; background: #f8fafc; border: 1px solid #e2e8f0; }",
    ".argument-subtitle { margin: 0 0 0.45rem; font-size: 0.82rem; font-weight: 700; color: #334155; }",
    ".argument-subtitle + .argument-list { margin-top: 0; }",
    ".argument-list { margin-bottom: 0.85rem; }",
    ".argument-list:last-child { margin-bottom: 0; }",
    ".argument-list.why li { color: #334155; }",
    ".argument-list.but-also li { color: #475569; }",
    ".argument-list.evidence li { color: #334155; }",
    ".entry-group { display: grid; gap: 0.6rem; margin: 0 0 1rem; }",
    ".entry-group blockquote { margin: 0; padding: 0.7rem 0.9rem; border-radius: 0.5rem; border-left: 3px solid #94a3b8; background: #f8fafc; }",
    ".entry-group.quotes blockquote { background: #eff6ff; border-left-color: #3b82f6; color: #1d4ed8; }",
    ".entry-group.dialogue blockquote { background: #fff7ed; border-left-color: #f59e0b; color: #9a3412; white-space: pre-wrap; }",
    ".entry-group.dialogue-windows { gap: 0.75rem; }",
    ".entry-group.dialogue-windows .dialogue-box { padding: 0.85rem 0.95rem; border-left-color: #f59e0b; background: #fff7ed; color: #7c2d12; }",
    ".dialogue-start-time { margin: 0 0 0.55rem; font-size: 0.78rem; font-weight: 700; color: #b45309; letter-spacing: 0.01em; }",
    ".dialogue-turn { margin: 0 0 0.55rem; }",
    ".dialogue-turn:last-child { margin-bottom: 0; }",
    ".dialogue-speaker { font-weight: 700; color: #9a3412; }",
    "ol { padding-left: 1.25rem; }",
  ].join("\n");
}

function buildChapterXhtml(chapter, language) {
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language)}">
  <head>
    <title>${escapeXml(chapter.title)}</title>
    <meta charset="utf-8" />
    <link rel="stylesheet" type="text/css" href="styles.css" />
  </head>
  <body>
    <section>
      <h2>${escapeXml(chapter.title)}</h2>
      ${chapter.bodyHtml}
    </section>
  </body>
</html>
`;
}

function buildNavXhtml(chapters, title, language) {
  const copy = getEpubCopy(language);
  return `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="${escapeXml(language)}">
  <head>
    <title>${escapeXml(title)} - ${escapeXml(copy.navTitleSuffix)}</title>
    <meta charset="utf-8" />
  </head>
  <body>
    <nav epub:type="toc" id="toc" xmlns:epub="http://www.idpf.org/2007/ops">
      <h1>${escapeXml(title)}</h1>
      <ol>
        ${chapters.map((chapter) => `<li><a href="${escapeXml(chapter.fileName)}">${escapeXml(chapter.title)}</a></li>`).join("\n")}
      </ol>
    </nav>
  </body>
</html>
`;
}

function buildTocNcx(chapters, identifier, title) {
  return `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head>
    <meta name="dtb:uid" content="${escapeXml(identifier)}" />
    <meta name="dtb:depth" content="1" />
    <meta name="dtb:totalPageCount" content="0" />
    <meta name="dtb:maxPageNumber" content="0" />
  </head>
  <docTitle><text>${escapeXml(title)}</text></docTitle>
  <navMap>
    ${chapters
      .map(
        (chapter, index) => `<navPoint id="nav-${index + 1}" playOrder="${index + 1}">
      <navLabel><text>${escapeXml(chapter.title)}</text></navLabel>
      <content src="${escapeXml(chapter.fileName)}" />
    </navPoint>`,
      )
      .join("\n")}
  </navMap>
</ncx>
`;
}

function buildContentOpf(chapters, identifier, title, language, sourceMeta) {
  const copy = getEpubCopy(language);
  const generatedDate = new Date().toISOString().slice(0, 10);
  return `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${escapeXml(identifier)}</dc:identifier>
    <dc:title>${escapeXml(title)}</dc:title>
    <dc:language>${escapeXml(language)}</dc:language>
    <dc:creator>${escapeXml(copy.creator)}</dc:creator>
    ${sourceMeta?.canonicalEpisodeUrl ? `<dc:source>${escapeXml(sourceMeta.canonicalEpisodeUrl)}</dc:source>` : ""}
    <dc:date>${escapeXml(generatedDate)}</dc:date>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav" />
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml" />
    <item id="css" href="styles.css" media-type="text/css" />
    ${chapters
      .map((chapter) => `<item id="${escapeXml(chapter.id)}" href="${escapeXml(chapter.fileName)}" media-type="application/xhtml+xml" />`)
      .join("\n    ")}
  </manifest>
  <spine toc="ncx">
    ${chapters.map((chapter) => `<itemref idref="${escapeXml(chapter.id)}" />`).join("\n    ")}
  </spine>
</package>
`;
}

function writeUint16(target, offset, value) {
  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  view.setUint16(offset, value, true);
}

function writeUint32(target, offset, value) {
  const view = new DataView(target.buffer, target.byteOffset, target.byteLength);
  view.setUint32(offset, value >>> 0, true);
}

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function getDosDateTime(date) {
  const year = Math.max(1980, date.getFullYear());
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = Math.floor(date.getSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day,
  };
}

function concatUint8Arrays(chunks) {
  const totalLength = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0);
  const output = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return output;
}

function buildStoredZip(entries) {
  const fileDate = getDosDateTime(new Date());
  const localChunks = [];
  const centralChunks = [];
  let localOffset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const dataBytes = typeof entry.data === "string" ? encoder.encode(entry.data) : entry.data;
    const checksum = crc32(dataBytes);

    const localHeader = new Uint8Array(30 + nameBytes.length);
    writeUint32(localHeader, 0, 0x04034b50);
    writeUint16(localHeader, 4, 20);
    writeUint16(localHeader, 6, 0);
    writeUint16(localHeader, 8, 0);
    writeUint16(localHeader, 10, fileDate.time);
    writeUint16(localHeader, 12, fileDate.date);
    writeUint32(localHeader, 14, checksum);
    writeUint32(localHeader, 18, dataBytes.byteLength);
    writeUint32(localHeader, 22, dataBytes.byteLength);
    writeUint16(localHeader, 26, nameBytes.length);
    writeUint16(localHeader, 28, 0);
    localHeader.set(nameBytes, 30);

    const centralHeader = new Uint8Array(46 + nameBytes.length);
    writeUint32(centralHeader, 0, 0x02014b50);
    writeUint16(centralHeader, 4, 20);
    writeUint16(centralHeader, 6, 20);
    writeUint16(centralHeader, 8, 0);
    writeUint16(centralHeader, 10, 0);
    writeUint16(centralHeader, 12, fileDate.time);
    writeUint16(centralHeader, 14, fileDate.date);
    writeUint32(centralHeader, 16, checksum);
    writeUint32(centralHeader, 20, dataBytes.byteLength);
    writeUint32(centralHeader, 24, dataBytes.byteLength);
    writeUint16(centralHeader, 28, nameBytes.length);
    writeUint16(centralHeader, 30, 0);
    writeUint16(centralHeader, 32, 0);
    writeUint16(centralHeader, 34, 0);
    writeUint16(centralHeader, 36, 0);
    writeUint32(centralHeader, 38, 0);
    writeUint32(centralHeader, 42, localOffset);
    centralHeader.set(nameBytes, 46);

    localChunks.push(localHeader, dataBytes);
    centralChunks.push(centralHeader);
    localOffset += localHeader.byteLength + dataBytes.byteLength;
  }

  const centralDirectory = concatUint8Arrays(centralChunks);
  const end = new Uint8Array(22);
  writeUint32(end, 0, 0x06054b50);
  writeUint16(end, 4, 0);
  writeUint16(end, 6, 0);
  writeUint16(end, 8, entries.length);
  writeUint16(end, 10, entries.length);
  writeUint32(end, 12, centralDirectory.byteLength);
  writeUint32(end, 16, localOffset);
  writeUint16(end, 20, 0);

  return new Blob([...localChunks, centralDirectory, end], { type: "application/epub+zip" });
}

async function sha256Hex(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash, (item) => item.toString(16).padStart(2, "0")).join("");
}

export async function createEpubFromBookletDraft(params) {
  if (!params.bookletDraft?.sections?.length) {
    throw new Error("请先生成 Booklet Draft。");
  }

  const finalized = finalizeBookletDraftForExport(params);

  const jobId = createLocalId("run");
  const createdAt = new Date().toISOString();
  const sourceRef = typeof params.metadata?.episode_url === "string" ? params.metadata.episode_url : undefined;
  const stages = [];
  const pushStage = (stage) => {
    stages.push({
      ...stage,
      ts: new Date().toISOString(),
    });
  };

  pushStage({
    stage: "normalization",
    input: {
      source_type: "booklet_draft",
      source_ref: sourceRef ?? null,
      section_count: finalized.bookletDraft.sections.length,
      draft_preview: JSON.stringify(finalized.bookletDraft, null, 2).slice(0, 2_500),
    },
    config: {
      flow: "booklet_draft_to_epub",
      output_format: "epub",
      execution_mode: "extension_local",
    },
  });

  pushStage({
    stage: "epub",
    input: {
      title: finalized.title,
      language: params.language,
      section_count: finalized.bookletDraft.sections.length,
    },
    config: {
      renderer: "browser_epub_writer_v1",
      compression: "stored",
    },
  });

  pushStage({
    stage: "validation",
    input: {
      title_before: finalized.validation.title_before || null,
      title_after: finalized.validation.title_after || null,
      canonical_speaker_count: finalized.validation.canonical_speakers.length,
      speaker_alias_count: Object.keys(finalized.validation.speaker_alias_map || {}).length,
    },
    output: {
      canonical_speakers: finalized.validation.canonical_speakers,
      speaker_alias_map: finalized.validation.speaker_alias_map,
    },
  });

  const chapters = buildChapterFiles(finalized.bookletDraft, finalized.workingNotes, finalized.sourceMeta, params.language);
  const identifier = jobId;
  const entries = [
    { name: "mimetype", data: "application/epub+zip" },
    {
      name: "META-INF/container.xml",
      data: `<?xml version="1.0" encoding="utf-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml" />
  </rootfiles>
</container>
`,
    },
    { name: "OEBPS/styles.css", data: buildStyles() },
    { name: "OEBPS/nav.xhtml", data: buildNavXhtml(chapters, finalized.bookletDraft.title, params.language) },
    { name: "OEBPS/toc.ncx", data: buildTocNcx(chapters, identifier, finalized.bookletDraft.title) },
    {
      name: "OEBPS/content.opf",
      data: buildContentOpf(chapters, identifier, finalized.bookletDraft.title, params.language, finalized.sourceMeta),
    },
    ...chapters.map((chapter) => ({
      name: `OEBPS/${chapter.fileName}`,
      data: buildChapterXhtml(chapter, params.language),
    })),
  ];

  const blob = buildStoredZip(entries);
  const sizeBytes = blob.size;
  const checksum = await sha256Hex(blob);
  const fileName = buildEpubFileName(finalized.title, jobId);

  pushStage({
    stage: "epub",
    output: {
      file_name: fileName,
      size_bytes: sizeBytes,
      checksum_sha256: checksum,
    },
  });

  return {
    job_id: jobId,
    status: "succeeded",
    created_at: createdAt,
    artifacts: [
      {
        type: "epub",
        file_name: fileName,
        size_bytes: sizeBytes,
        expires_at: null,
        download_url: null,
      },
    ],
    blob,
    stages,
    traceability: {
      source_type: "booklet_draft",
      source_ref: sourceRef ?? "internal://source-ref",
      generated_at: new Date().toISOString(),
    },
  };
}
