const SOURCE_CONTEXT_MAX_CHARS = 6000;
const IMPORTABLE_SOURCE_TYPES = new Set(["xiaoyuzhou_episode"]);
const TRANSCRIPT_STATUS_VALUES = new Set([
  "imported_with_transcript",
  "imported_without_transcript",
  "import_failed",
]);

function cleanLine(input, maxLength = 300) {
  return String(input || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function cleanBlockText(input, maxLength = 24000) {
  return String(input || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLength);
}

function cleanTranscriptText(input, maxLength = 120000) {
  return String(input || "")
    .replace(/\r\n/g, "\n")
    .replace(/\u00a0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, maxLength);
}

function decodeHtmlEntities(input) {
  return String(input || "")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function extractTagAttr(html, tagName, attrName, attrValue, contentAttr = "content") {
  const pattern = new RegExp(
    `<${tagName}[^>]*${attrName}=["']${attrValue}["'][^>]*${contentAttr}=["']([^"']+)["'][^>]*>`,
    "i",
  );
  const reversePattern = new RegExp(
    `<${tagName}[^>]*${contentAttr}=["']([^"']+)["'][^>]*${attrName}=["']${attrValue}["'][^>]*>`,
    "i",
  );
  const match = html.match(pattern) || html.match(reversePattern);
  return decodeHtmlEntities(match?.[1] || "");
}

function extractCanonicalUrl(html) {
  return decodeHtmlEntities(
    html.match(/<link[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["'][^>]*>/i)?.[1] || "",
  );
}

function extractSchemaPodcastEpisode(html) {
  const match = html.match(/<script[^>]*name=["']schema:podcast-show["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!match?.[1]) {
    return null;
  }
  try {
    return JSON.parse(match[1]);
  } catch (_error) {
    return null;
  }
}

function cleanXiaoyuzhouDocumentTitle(input) {
  return cleanLine(String(input || "").replace(/\s*[|-]\s*小宇宙[\s\S]*$/i, ""), 180);
}

function isXiaoyuzhouHost(hostname) {
  return /(^|\.)xiaoyuzhoufm\.com$/i.test(String(hostname || ""));
}

function normalizeSourceType(input) {
  const cleaned = cleanLine(input, 80);
  if (IMPORTABLE_SOURCE_TYPES.has(cleaned)) {
    return cleaned;
  }
  return "xiaoyuzhou_episode";
}

function normalizeTranscriptStatus(input, transcriptText) {
  const cleaned = cleanLine(input, 80);
  if (TRANSCRIPT_STATUS_VALUES.has(cleaned)) {
    return cleaned;
  }
  if (transcriptText) {
    return "imported_with_transcript";
  }
  return "";
}

export function normalizeXiaoyuzhouEpisodeUrl(input) {
  const raw = String(input || "").trim();
  if (!raw) {
    throw new Error("请先填写来源链接。");
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (_error) {
    throw new Error("来源链接不是合法网址。");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("来源链接只支持 http 或 https。");
  }
  if (!isXiaoyuzhouHost(parsed.hostname)) {
    throw new Error("只支持小宇宙单集链接（/episode/），不支持节目主页（/podcast/）。");
  }
  parsed.protocol = "https:";
  parsed.hash = "";
  return parsed.toString();
}

export function normalizeSupportedSourceUrl(input) {
  return normalizeXiaoyuzhouEpisodeUrl(input);
}

export function normalizeImportedSource(sourceLike) {
  if (!sourceLike) {
    return null;
  }
  const sourceUrl = cleanLine(sourceLike.sourceUrl, 1000);
  const canonicalEpisodeUrl = cleanLine(sourceLike.canonicalEpisodeUrl || sourceUrl, 1000);
  const sourceTitle = cleanLine(sourceLike.sourceTitle, 300);
  const shownotesText = cleanBlockText(sourceLike.shownotesText, 24000);
  const audioUrl = cleanLine(sourceLike.audioUrl, 1000);
  const transcriptText = cleanTranscriptText(sourceLike.transcriptText, 120000);
  const transcriptStatus = normalizeTranscriptStatus(sourceLike.transcriptStatus, transcriptText);
  if (!sourceUrl && !canonicalEpisodeUrl && !sourceTitle && !shownotesText && !audioUrl && !transcriptText) {
    return null;
  }
  return {
    sourceType: normalizeSourceType(sourceLike.sourceType),
    sourceUrl: sourceUrl || canonicalEpisodeUrl,
    canonicalEpisodeUrl,
    sourceTitle,
    shownotesText,
    audioUrl,
    transcriptText,
    transcriptStatus,
    importedAt: cleanLine(sourceLike.importedAt, 80) || new Date().toISOString(),
  };
}

export function isSourceImportUsableForUrl(sourceImport, sourceUrl) {
  const normalizedSource = normalizeImportedSource(sourceImport);
  const normalizedUrl = cleanLine(sourceUrl, 1000);
  if (!normalizedUrl) {
    return !normalizedSource;
  }
  if (!normalizedSource) {
    return false;
  }
  return [normalizedSource.sourceUrl, normalizedSource.canonicalEpisodeUrl].includes(normalizedUrl);
}

export function buildSourceContextFromImport(sourceImport) {
  const normalizedSource = normalizeImportedSource(sourceImport);
  if (!normalizedSource?.sourceTitle) {
    return null;
  }
  return {
    sourceType: normalizedSource.sourceType,
    canonicalEpisodeUrl: normalizedSource.canonicalEpisodeUrl || normalizedSource.sourceUrl,
    trustedTitle: normalizedSource.sourceTitle,
    shownotesText: cleanBlockText(normalizedSource.shownotesText, SOURCE_CONTEXT_MAX_CHARS),
  };
}

export function serializeSourceContextForPrompt(sourceContext) {
  if (!sourceContext?.trustedTitle) {
    return "无";
  }
  const lines = [
    `source_type: ${cleanLine(sourceContext.sourceType, 80) || "xiaoyuzhou_episode"}`,
    `trusted_title: ${cleanLine(sourceContext.trustedTitle, 300)}`,
  ];
  if (sourceContext.canonicalEpisodeUrl) {
    lines.push(`canonical_episode_url: ${cleanLine(sourceContext.canonicalEpisodeUrl, 1000)}`);
  }
  if (sourceContext.shownotesText) {
    lines.push("shownotes:");
    lines.push(cleanBlockText(sourceContext.shownotesText, SOURCE_CONTEXT_MAX_CHARS));
  }
  return lines.join("\n");
}

export function parseXiaoyuzhouEpisodeHtml(html, { requestedUrl = "" } = {}) {
  const schemaEpisode = extractSchemaPodcastEpisode(html);
  const canonicalEpisodeUrl = cleanLine(
    schemaEpisode?.url || extractCanonicalUrl(html) || requestedUrl,
    1000,
  );
  if (!canonicalEpisodeUrl) {
    throw new Error("已拿到页面内容，但没有找到小宇宙单集链接。");
  }
  let canonicalParsed;
  try {
    canonicalParsed = new URL(canonicalEpisodeUrl);
  } catch (_error) {
    throw new Error("已拿到页面内容，但解析出的单集链接不合法。");
  }
  if (!isXiaoyuzhouHost(canonicalParsed.hostname) || !/\/episode\//i.test(canonicalParsed.pathname)) {
    throw new Error("只支持小宇宙单集链接（/episode/），不支持节目主页（/podcast/）。");
  }

  const sourceTitle =
    cleanLine(schemaEpisode?.name, 300) ||
    cleanLine(extractTagAttr(html, "meta", "property", "og:title"), 300) ||
    cleanXiaoyuzhouDocumentTitle(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "");
  if (!sourceTitle) {
    throw new Error("已打开小宇宙页面，但没有解析出标题。");
  }

  const shownotesText = cleanBlockText(
    schemaEpisode?.description ||
      extractTagAttr(html, "meta", "property", "og:description") ||
      extractTagAttr(html, "meta", "name", "description"),
    24000,
  );
  const audioUrl =
    cleanLine(schemaEpisode?.associatedMedia?.contentUrl, 1000) ||
    cleanLine(extractTagAttr(html, "meta", "property", "og:audio"), 1000);

  return normalizeImportedSource({
    sourceType: "xiaoyuzhou_episode",
    sourceUrl: cleanLine(requestedUrl || canonicalEpisodeUrl, 1000) || canonicalEpisodeUrl,
    canonicalEpisodeUrl,
    sourceTitle,
    shownotesText,
    audioUrl,
    transcriptStatus: "imported_without_transcript",
    importedAt: new Date().toISOString(),
  });
}

export async function importXiaoyuzhouEpisodeFromUrl(sourceUrl, { fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== "function") {
    throw new Error("当前环境不支持导入播客来源。");
  }
  const normalizedSourceUrl = normalizeXiaoyuzhouEpisodeUrl(sourceUrl);
  let response;
  try {
    response = await fetchImpl(normalizedSourceUrl, {
      headers: {
        accept: "text/html,application/xhtml+xml",
      },
    });
  } catch (_error) {
    throw new Error("导入来源失败：无法连接小宇宙页面。");
  }

  if (!response.ok) {
    throw new Error(`导入来源失败：小宇宙页面返回 ${response.status}。`);
  }

  const html = await response.text();
  if (!cleanLine(html, 40)) {
    throw new Error("导入来源失败：拿到的页面内容为空。");
  }
  return parseXiaoyuzhouEpisodeHtml(html, {
    requestedUrl: normalizedSourceUrl,
  });
}

export async function importSourceFromUrl(sourceUrl, { fetchImpl = globalThis.fetch } = {}) {
  const normalized = String(sourceUrl || "").trim();
  if (!normalized) {
    throw new Error("请先填写来源链接。");
  }
  let parsed;
  try {
    parsed = new URL(normalized);
  } catch (_error) {
    throw new Error("来源链接不是合法网址。");
  }
  if (isXiaoyuzhouHost(parsed.hostname)) {
    return importXiaoyuzhouEpisodeFromUrl(normalized, { fetchImpl });
  }
  throw new Error("只支持小宇宙单集链接（/episode/），不支持节目主页（/podcast/）。");
}
