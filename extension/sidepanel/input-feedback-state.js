function normalizeInterfaceLanguage(interfaceLanguage = "") {
  return String(interfaceLanguage || "").trim() === "en" ? "en" : "zh-CN";
}

export function buildSourceImportSuccessMessage(sourceImport, interfaceLanguage = "zh-CN") {
  const language = normalizeInterfaceLanguage(interfaceLanguage);
  const ready = [];
  if (sourceImport?.sourceTitle) {
    ready.push(language === "en" ? "title" : "标题");
  }
  const missing = [];
  if (!sourceImport?.shownotesText) {
    missing.push("shownotes");
  } else {
    ready.push("shownotes");
  }
  if (!sourceImport?.audioUrl) {
    missing.push(language === "en" ? "audio URL" : "音频链接");
  } else {
    ready.push(language === "en" ? "audio URL" : "音频链接");
  }
  if (!missing.length) {
    return language === "en"
      ? "Source info imported: title, shownotes, and audio URL are all ready."
      : "已导入来源信息：标题、shownotes 和音频链接都已补充。";
  }
  return language === "en"
    ? `Source info imported: ready ${ready.join(", ")}; still missing ${missing.join(", ")}. This run will still use the transcript as the main input.`
    : `已导入来源信息：已补充${ready.join("、")}；还缺少${missing.join("、")}。本次生成仍会以逐字稿为主。`;
}

export function buildSourceImportFeedbackState({
  phase = "idle",
  sourceImport = null,
  errorMessage = "",
  interfaceLanguage = "zh-CN",
} = {}) {
  const language = normalizeInterfaceLanguage(interfaceLanguage);
  if (phase === "loading") {
    return { message: language === "en" ? "Importing source info..." : "正在导入来源信息…", tone: "muted" };
  }
  if (phase === "success") {
    return {
      message: buildSourceImportSuccessMessage(sourceImport, language),
      tone: "success",
    };
  }
  if (phase === "error") {
    return {
      message: String(errorMessage || (language === "en" ? "Source import failed. Please try again." : "导入来源失败。请重试。")).trim(),
      tone: "error",
    };
  }
  if (phase === "stale") {
    return {
      message: language === "en" ? "The source link changed. Import it again." : "链接已更新，请重新导入来源信息。",
      tone: "muted",
    };
  }
  return { message: "", tone: "muted" };
}

export function buildTranscriptIdleMessage(entryMode, interfaceLanguage = "zh-CN") {
  const language = normalizeInterfaceLanguage(interfaceLanguage);
  if (entryMode === "transcript_missing") {
    return language === "en"
      ? "Once you have a transcript, paste it here or upload a .txt file."
      : "拿到逐字稿后，可直接粘贴，也可上传 .txt 文档。";
  }
  return language === "en"
    ? "Paste transcript text directly, or upload a .txt transcript file."
    : "";
}

export function buildTranscriptFeedbackState({
  phase = "idle",
  entryMode = "transcript_ready",
  fileName = "",
  errorMessage = "",
  interfaceLanguage = "zh-CN",
} = {}) {
  const language = normalizeInterfaceLanguage(interfaceLanguage);
  if (phase === "loading") {
    return { message: language === "en" ? "Reading transcript file..." : "正在读取逐字稿文档…", tone: "muted" };
  }
  if (phase === "success") {
    return {
      message:
        language === "en"
          ? `Transcript file imported: ${fileName || "selected file"}. You can continue to EPUB now.`
          : `已导入逐字稿文档：${fileName || "已选文件"}。现在可以继续生成 EPUB 电子书。`,
      tone: "success",
    };
  }
  if (phase === "error") {
    return {
      message: String(
        errorMessage || (language === "en" ? "Transcript file could not be read. Try again or paste the text directly." : "逐字稿文件读取失败，请重试或改用粘贴文本"),
      ).trim(),
      tone: "error",
    };
  }
  if (phase === "ready") {
    return {
      message:
        language === "en"
          ? "Transcript detected. You can continue to EPUB now."
          : "已检测到逐字稿内容，现在可以继续生成 EPUB 电子书。",
      tone: "success",
    };
  }
  return {
    message: buildTranscriptIdleMessage(entryMode, language),
    tone: "muted",
  };
}
