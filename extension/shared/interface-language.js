export const INTERFACE_LANGUAGE_KEY = "pte_interface_language_v1";
export const DEFAULT_INTERFACE_LANGUAGE = "zh-CN";

export function normalizeInterfaceLanguage(input = "") {
  return String(input || "").trim() === "en" ? "en" : DEFAULT_INTERFACE_LANGUAGE;
}

export async function loadInterfaceLanguage(storageArea) {
  if (!storageArea?.get) {
    return DEFAULT_INTERFACE_LANGUAGE;
  }
  const stored = await storageArea.get([INTERFACE_LANGUAGE_KEY]);
  return normalizeInterfaceLanguage(stored?.[INTERFACE_LANGUAGE_KEY]);
}

export async function persistInterfaceLanguage(storageArea, language) {
  if (!storageArea?.set) {
    return normalizeInterfaceLanguage(language);
  }
  const normalized = normalizeInterfaceLanguage(language);
  await storageArea.set({ [INTERFACE_LANGUAGE_KEY]: normalized });
  return normalized;
}

export function inferTranscriptContentLanguage(transcriptText = "", fallbackLanguage = "zh-CN") {
  const text = String(transcriptText || "").trim();
  if (!text) {
    return String(fallbackLanguage || "zh-CN").trim() || "zh-CN";
  }

  const cjkCount = (text.match(/[\u3400-\u9fff]/g) || []).length;
  const latinCount = (text.match(/[A-Za-z]/g) || []).length;
  const englishWordCount = (text.match(/\b[A-Za-z]{2,}\b/g) || []).length;

  if (cjkCount >= 24 && cjkCount >= latinCount / 2) {
    return "zh-CN";
  }

  if (latinCount >= 80 && englishWordCount >= 20 && cjkCount <= Math.max(12, Math.floor(latinCount * 0.1))) {
    return "en";
  }

  if (cjkCount === 0 && englishWordCount >= 8) {
    return "en";
  }

  if (cjkCount > latinCount) {
    return "zh-CN";
  }

  if (latinCount > cjkCount) {
    return "en";
  }

  return String(fallbackLanguage || "zh-CN").trim() || "zh-CN";
}
