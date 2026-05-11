import { DEFAULT_POPUP_PATH, deriveActionBehavior } from "./action-state.js";

const WORKSPACE_KEY = "pte_workspace_v1";
const ENTRY_MODE_KEY = "pendingEntryMode";

async function applyActionBehavior() {
  const stored = await chrome.storage.local.get([WORKSPACE_KEY, ENTRY_MODE_KEY]);
  const behavior = deriveActionBehavior({
    workspace: stored[WORKSPACE_KEY] || null,
    pendingEntryMode: stored[ENTRY_MODE_KEY] || "",
  });
  await chrome.action.setPopup({
    popup: behavior.popupPath,
  });
  await chrome.sidePanel.setPanelBehavior({
    openPanelOnActionClick: behavior.openPanelOnActionClick,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void applyActionBehavior().catch(console.error);
});

chrome.runtime.onStartup.addListener(() => {
  void applyActionBehavior().catch(console.error);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== "local") {
    return;
  }
  if (!changes[WORKSPACE_KEY] && !changes[ENTRY_MODE_KEY]) {
    return;
  }
  void applyActionBehavior().catch(console.error);
});

void applyActionBehavior().catch(async (error) => {
  console.error(error);
  await chrome.action.setPopup({ popup: DEFAULT_POPUP_PATH }).catch(console.error);
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(console.error);
});
