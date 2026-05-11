import { hasResumableHelperWorkspace } from "./popup-state.js";

const ENTRY_MODE_KEY = "pendingEntryMode";
const ENTRY_MODE_UPDATED_AT_KEY = "pendingEntryModeUpdatedAt";
const WORKSPACE_KEY = "pte_workspace_v1";

const popupCopy = {
  brand: "小宇宙电子书转换器",
  title: "从哪里开始？",
  readyTitle: "我有逐字稿",
  readyMetaLabel: "支持格式",
  readyMetaValue: ".txt",
  readyFlowLabel: "你可以这样开始：",
  readyFlow: [
    "直接粘贴逐字稿 或 上传逐字稿 .txt 文档",
    "→ 粘贴小宇宙链接（可选）",
    "→ 检查内容",
    "→ 生成电子书",
  ],
  readyButton: "去粘贴逐字稿",
  helperTitle: "我只有来源链接",
  helperMetaLabel: "支持平台",
  helperMetaValue: "小宇宙",
  helperFlowLabel: "你可以这样开始：",
  helperFlow: [
    "粘贴小宇宙链接",
    "→ 粘贴或上传逐字稿",
    "→ 检查内容",
    "→ 生成电子书",
  ],
  helperButton: "去导入来源",
  documentTitle: "小宇宙电子书转换器",
};

const popupElements = {
  brand: document.getElementById("popup-brand"),
  title: document.getElementById("popup-title"),
  readyTitle: document.getElementById("ready-title"),
  readyMetaLabel: document.getElementById("ready-meta-label"),
  readyMetaValue: document.getElementById("ready-meta-value"),
  readyCopy: document.getElementById("ready-copy"),
  readyButton: document.getElementById("ready-button"),
  helperTitle: document.getElementById("helper-title"),
  helperMetaLabel: document.getElementById("helper-meta-label"),
  helperMetaValue: document.getElementById("helper-meta-value"),
  helperCopy: document.getElementById("helper-copy"),
  helperButton: document.getElementById("helper-button"),
};

function renderFlowList(container, label, steps) {
  if (!container) {
    return;
  }
  const safeSteps = Array.isArray(steps) ? steps.filter(Boolean) : [];
  container.innerHTML = `
    <div class="entry-copy-label">${label}</div>
    <ul class="entry-flow-list">
      ${safeSteps.map((step) => `<li>${step}</li>`).join("")}
    </ul>
  `;
}

function applyPopupCopy() {
  document.documentElement.lang = "zh-CN";
  document.title = popupCopy.documentTitle;
  popupElements.brand.textContent = popupCopy.brand;
  popupElements.title.textContent = popupCopy.title;

  popupElements.readyTitle.textContent = popupCopy.readyTitle;
  popupElements.readyMetaLabel.textContent = popupCopy.readyMetaLabel;
  popupElements.readyMetaValue.textContent = popupCopy.readyMetaValue;
  renderFlowList(popupElements.readyCopy, popupCopy.readyFlowLabel, popupCopy.readyFlow);
  popupElements.readyButton.textContent = popupCopy.readyButton;

  popupElements.helperTitle.textContent = popupCopy.helperTitle;
  popupElements.helperMetaLabel.textContent = popupCopy.helperMetaLabel;
  popupElements.helperMetaValue.textContent = popupCopy.helperMetaValue;
  renderFlowList(popupElements.helperCopy, popupCopy.helperFlowLabel, popupCopy.helperFlow);
  popupElements.helperButton.textContent = popupCopy.helperButton;
}

async function openSidepanelInCurrentWindow() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.windowId) {
    window.close();
    return;
  }
  await chrome.sidePanel.open({ windowId: tab.windowId });
  window.close();
}

async function openSidepanelForEntryMode(entryMode) {
  await chrome.storage.local.set({
    [ENTRY_MODE_KEY]: entryMode,
    [ENTRY_MODE_UPDATED_AT_KEY]: new Date().toISOString(),
  });
  await openSidepanelInCurrentWindow();
}

for (const button of document.querySelectorAll("[data-entry-mode]")) {
  button.addEventListener("click", async () => {
    const entryMode = button.dataset.entryMode;
    if (!entryMode) {
      return;
    }
    await openSidepanelForEntryMode(entryMode);
  });
}

void (async () => {
  applyPopupCopy();
  const stored = await chrome.storage.local.get([WORKSPACE_KEY]);
  if (hasResumableHelperWorkspace(stored[WORKSPACE_KEY])) {
    await openSidepanelInCurrentWindow();
    return;
  }
  document.body.classList.add("popup-ready");
})().catch((error) => {
  console.error(error);
  applyPopupCopy();
  document.body.classList.add("popup-ready");
});
