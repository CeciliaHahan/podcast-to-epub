import assert from "node:assert/strict";

import {
  DEFAULT_POPUP_PATH,
  deriveActionBehavior,
  shouldResumeUnfinishedWorkspace,
} from "../extension/action-state.js";

{
  assert.equal(
    shouldResumeUnfinishedWorkspace({
      workspace: null,
      pendingEntryMode: "",
    }),
    false,
  );
}

{
  assert.equal(
    shouldResumeUnfinishedWorkspace({
      workspace: {
        entryMode: "transcript_missing",
      },
      pendingEntryMode: "",
    }),
    true,
  );
}

{
  assert.equal(
    shouldResumeUnfinishedWorkspace({
      workspace: {
        entryMode: "transcript_missing",
        artifactSummary: { file_name: "done.epub" },
      },
      pendingEntryMode: "",
    }),
    false,
  );
}

{
  assert.equal(
    shouldResumeUnfinishedWorkspace({
      workspace: {
        entryMode: "transcript_missing",
        artifactSummary: { file_name: "done.epub" },
      },
      pendingEntryMode: "transcript_missing",
    }),
    false,
  );
}

{
  assert.equal(
    shouldResumeUnfinishedWorkspace({
      workspace: null,
      pendingEntryMode: "transcript_missing",
    }),
    true,
  );
}

{
  assert.deepEqual(
    deriveActionBehavior({
      workspace: null,
      pendingEntryMode: "",
    }),
    {
      shouldResume: false,
      popupPath: DEFAULT_POPUP_PATH,
      openPanelOnActionClick: false,
    },
  );
}

{
  assert.deepEqual(
    deriveActionBehavior({
      workspace: {
        entryMode: "transcript_missing",
      },
      pendingEntryMode: "",
    }),
    {
      shouldResume: true,
      popupPath: "",
      openPanelOnActionClick: true,
    },
  );
}

console.log("action state guards: ok");
