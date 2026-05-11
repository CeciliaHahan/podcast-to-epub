function cleanValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

function coalesce(...values) {
  for (const value of values) {
    const cleaned = cleanValue(value);
    if (cleaned) {
      return cleaned;
    }
  }
  return "";
}

export function buildExportSourceInput({
  sourceImport = null,
  sourceContext = null,
  sourceTitleHint = "",
  metadata = null,
} = {}) {
  const sourceTitle = coalesce(
    sourceImport?.sourceTitle,
    sourceContext?.trustedTitle,
    sourceContext?.trusted_title,
    sourceTitleHint,
  );
  const canonicalEpisodeUrl = coalesce(
    sourceImport?.canonicalEpisodeUrl,
    sourceContext?.canonicalEpisodeUrl,
    sourceContext?.canonical_episode_url,
    sourceImport?.sourceUrl,
    metadata?.episode_url,
  );
  const sourceUrl = coalesce(
    sourceImport?.sourceUrl,
    sourceImport?.canonicalEpisodeUrl,
    sourceContext?.canonicalEpisodeUrl,
    sourceContext?.canonical_episode_url,
    metadata?.episode_url,
  );
  const shownotesText = coalesce(
    sourceImport?.shownotesText,
    sourceContext?.shownotesText,
    sourceContext?.shownotes_text,
  );
  const sourceType = coalesce(
    sourceImport?.sourceType,
    sourceContext?.sourceType,
    sourceContext?.source_type,
  );

  if (!sourceTitle && !canonicalEpisodeUrl && !sourceUrl && !shownotesText && !sourceType) {
    return null;
  }

  return {
    sourceTitle,
    canonicalEpisodeUrl,
    sourceUrl,
    shownotesText,
    sourceType,
  };
}
