export {
  DEFAULT_LLM_SETTINGS,
  LLM_INPUT_MAX_CHARS,
  createBookletDraftFromWorkingNotes,
  createWorkingNotesFromTranscript,
  normalizeTranscriptInput,
  normalizeWorkingNotes,
} from "../../extension/sidepanel/local-pipeline.js";

export { createEpubFromBookletDraft } from "../../extension/sidepanel/local-epub.js";
