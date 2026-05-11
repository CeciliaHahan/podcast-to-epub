import { resolveRunTitleState } from "./pipeline-state.js";

export function resolvePipelineStartRequest({
  startStage = "notes",
  transcriptText = "",
  maxChars = 0,
  hasWorkingNotes = false,
  hasBookletDraft = false,
  hasFreshDerivedState = true,
  userTitle = "",
  generatedTitle = "",
  latestDraftTitle = "",
  latestWorkingNotesTitle = "",
  language = "",
  episodeUrl = "",
} = {}) {
  const normalizedTranscriptText = String(transcriptText || "").trim();
  if (!normalizedTranscriptText) {
    throw new Error("请先粘贴逐字稿，或上传 .txt 逐字稿文档，再生成。");
  }
  if (maxChars > 0 && normalizedTranscriptText.length > maxChars) {
    throw new Error(`逐字稿太长了。当前上限是 ${maxChars.toLocaleString()} 个字符。`);
  }
  if (startStage !== "notes" && !hasWorkingNotes) {
    throw new Error("当前没有可继续使用的内容要点。请先从头生成一次。");
  }
  if (startStage === "epub" && !hasBookletDraft) {
    throw new Error("当前没有可继续使用的电子书草稿。请先重新生成电子书草稿。");
  }
  if (startStage !== "notes" && !hasFreshDerivedState) {
    throw new Error("当前可继续使用的中间结果属于上一份逐字稿。请先从头生成一次。");
  }

  const resolvedTitle = resolveRunTitleState({
    startStage,
    userTitle,
    generatedTitle,
    latestDraftTitle,
    latestWorkingNotesTitle,
  });

  return {
    transcriptText: normalizedTranscriptText,
    language: String(language || "").trim(),
    episodeUrl: String(episodeUrl || "").trim() || undefined,
    currentTitle: resolvedTitle.currentTitle,
    titleHint: resolvedTitle.titleHint,
    sourceTitleHint: String(generatedTitle || userTitle || "").trim(),
  };
}
