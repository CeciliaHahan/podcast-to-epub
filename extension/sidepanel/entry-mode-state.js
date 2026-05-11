export const DEFAULT_ENTRY_MODE = "transcript_ready";
export const HELPER_ENTRY_MODE = "transcript_missing";

export function normalizeEntryMode(value = "") {
  return String(value || "").trim() === HELPER_ENTRY_MODE ? HELPER_ENTRY_MODE : DEFAULT_ENTRY_MODE;
}

export function deriveTranscriptMissingLayout({
  sourceType = "",
  hasImportedSource = false,
  hasImportedTranscript = false,
} = {}) {
  const useHelperFlowLayout = hasImportedSource;
  return {
    useHelperFlowLayout,
    showHelperFlowPanel: useHelperFlowLayout,
    showTranscriptField: hasImportedSource,
  };
}

export function resolveRestoredEntryMode({
  entryMode = "",
  sourceImport = null,
  transcriptText = "",
} = {}) {
  return normalizeEntryMode(entryMode);
}
