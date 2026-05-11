function cleanLine(input, maxLength = 180) {
  if (typeof input !== "string") {
    return "";
  }
  return input.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function isBadArtifactTitle(input) {
  const candidate = cleanLine(input, 120);
  if (!candidate) {
    return true;
  }
  if (/^\d{4}[-年/.]\d{1,2}[-月/.]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2})?$/.test(candidate)) {
    return true;
  }
  if (/^(keywords|transcript)$/i.test(candidate)) {
    return true;
  }
  if (/^(speaker\s*\d+|发言人\s*\d+)$/i.test(candidate)) {
    return true;
  }
  if (/^(?:大家好|欢迎收听|我是|hello|hi)(?:$|[\s，,。.!！?？：:])/i.test(candidate)) {
    return true;
  }
  if (/(哈){2,}|哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸/i.test(candidate)) {
    return true;
  }
  if (/[?？]$/.test(candidate)) {
    return true;
  }
  if (/(对不起|不要这样说话|录过吗)/.test(candidate)) {
    return true;
  }
  const keywordParts = candidate
    .replace(/^[^:：]*[:：]\s*/, "")
    .split(/[\/｜|]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (keywordParts.length >= 3 && keywordParts.every((item) => item.length <= 8 && !/[。.!！?？]/.test(item))) {
    return true;
  }
  if (/^这期我们厉害了[。.!！?？]?$/i.test(candidate)) {
    return true;
  }
  if (/[。.!！]$/.test(candidate) && !/[：:｜|《》]/.test(candidate)) {
    return true;
  }
  return candidate.length < 6;
}

function shortenDerivedTitle(input, maxLength = 36) {
  const candidate = cleanLine(input, 120)
    .replace(/^[\d一二三四五六七八九十]+[.．、)\]）]\s*/, "")
    .replace(/^第[\d一二三四五六七八九十百]+[章节篇部分]\s*/, "")
    .replace(/\s*[。.!！?？]+$/, "")
    .trim();
  if (!candidate) {
    return "";
  }
  if (candidate.length <= maxLength) {
    return candidate;
  }
  for (const separator of ["：", ":", "｜", "|", " - ", " – ", " —— ", "，", ","]) {
    const head = candidate.split(separator)[0]?.trim();
    if (head && head.length >= 6 && head.length <= maxLength) {
      return head;
    }
  }
  return candidate.slice(0, maxLength).trim();
}

function deriveTitleFromSummary(summary) {
  for (const item of summary || []) {
    const candidate = shortenDerivedTitle(item, 32);
    if (candidate && !isBadArtifactTitle(candidate)) {
      return candidate;
    }
  }
  return "";
}

function deriveTitleFromSections(sections) {
  for (const section of sections || []) {
    const candidate = shortenDerivedTitle(section?.heading, 36);
    if (candidate && !isBadArtifactTitle(candidate)) {
      return candidate;
    }
  }
  return "";
}

export function chooseArtifactTitle(primaryTitle, fallbackTitle, { summary = [], sections = [] } = {}) {
  const primary = cleanLine(primaryTitle, 120);
  if (!isBadArtifactTitle(primary)) {
    return primary;
  }
  const fallback = cleanLine(fallbackTitle, 120);
  if (!isBadArtifactTitle(fallback)) {
    return fallback;
  }
  const sectionDerived = deriveTitleFromSections(sections);
  if (sectionDerived) {
    return sectionDerived;
  }
  const summaryDerived = deriveTitleFromSummary(summary);
  if (summaryDerived) {
    return summaryDerived;
  }
  return primary || fallback;
}

export function chooseValidatedExportTitle({
  userTitle = "",
  sourceTitle = "",
  workingNotesTitle = "",
  draftTitle = "",
  sections = [],
  summary = [],
} = {}) {
  const trustedSourceTitle = cleanLine(sourceTitle, 120);
  const sourceTitleLooksLikePlaceholder =
    /^\d{4}[-年/.]\d{1,2}[-月/.]\d{1,2}(?:日)?(?:\s+\d{1,2}:\d{2})?$/.test(trustedSourceTitle) ||
    /^(keywords|transcript)$/i.test(trustedSourceTitle) ||
    /^(speaker\s*\d+|发言人\s*\d+)$/i.test(trustedSourceTitle) ||
    /^(?:大家好|欢迎收听|我是|hello|hi)(?:$|[\s，,。.!！?？：:])/i.test(trustedSourceTitle);
  if (trustedSourceTitle && !sourceTitleLooksLikePlaceholder) {
    return trustedSourceTitle;
  }
  const orderedCandidates = [userTitle, workingNotesTitle, draftTitle];
  for (const item of orderedCandidates) {
    const candidate = cleanLine(item, 120);
    if (!isBadArtifactTitle(candidate)) {
      return candidate;
    }
  }
  const sectionDerived = deriveTitleFromSections(sections);
  if (sectionDerived) {
    return sectionDerived;
  }
  const summaryDerived = deriveTitleFromSummary(summary);
  if (summaryDerived) {
    return summaryDerived;
  }
  return cleanLine(draftTitle || workingNotesTitle || sourceTitle || userTitle, 120);
}

export function normalizeSpeakerLabel(input) {
  return cleanLine(input, 40).toLowerCase().replace(/\s+/g, "");
}

export function isGenericSpeakerLabelValue(input) {
  return /^(speaker\s*\d+|发言人\s*\d+)$/i.test(cleanLine(input, 40));
}
