export const DEFAULT_POPUP_PATH = "popup/popup.html";

function hasResumableEntryMode(entryMode = "") {
  return entryMode === "transcript_missing" || entryMode === "transcript_ready";
}

export function shouldResumeUnfinishedWorkspace({
  workspace = null,
  pendingEntryMode = "",
} = {}) {
  if (workspace?.artifactSummary) {
    return false;
  }
  if (workspace && hasResumableEntryMode(workspace.entryMode)) {
    return true;
  }
  return hasResumableEntryMode(pendingEntryMode);
}

export function deriveActionBehavior({
  workspace = null,
  pendingEntryMode = "",
} = {}) {
  const shouldResume = shouldResumeUnfinishedWorkspace({
    workspace,
    pendingEntryMode,
  });
  return {
    shouldResume,
    popupPath: shouldResume ? "" : DEFAULT_POPUP_PATH,
    openPanelOnActionClick: shouldResume,
  };
}
