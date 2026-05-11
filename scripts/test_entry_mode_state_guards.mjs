import assert from "node:assert/strict";

import {
  DEFAULT_ENTRY_MODE,
  HELPER_ENTRY_MODE,
  deriveTranscriptMissingLayout,
  normalizeEntryMode,
  resolveRestoredEntryMode,
} from "../extension/sidepanel/entry-mode-state.js";

assert.equal(DEFAULT_ENTRY_MODE, "transcript_ready");
assert.equal(HELPER_ENTRY_MODE, "transcript_missing");
assert.equal(normalizeEntryMode("transcript_missing"), "transcript_missing");
assert.equal(normalizeEntryMode("else"), "transcript_ready");

assert.deepEqual(
  deriveTranscriptMissingLayout({
    hasImportedSource: true,
    hasImportedTranscript: false,
  }),
  {
    useHelperFlowLayout: true,
    showHelperFlowPanel: true,
    showTranscriptField: true,
  },
);

assert.deepEqual(
  deriveTranscriptMissingLayout({
    sourceType: "xiaoyuzhou_episode",
    hasImportedSource: true,
    hasImportedTranscript: false,
  }),
  {
    useHelperFlowLayout: true,
    showHelperFlowPanel: true,
    showTranscriptField: true,
  },
);

assert.equal(
  resolveRestoredEntryMode({
    entryMode: "transcript_missing",
    sourceImport: {
      sourceType: "xiaoyuzhou_episode",
      transcriptStatus: "imported_without_transcript",
    },
    transcriptText: "",
  }),
  "transcript_missing",
);

console.log("entry mode state guards: ok");
