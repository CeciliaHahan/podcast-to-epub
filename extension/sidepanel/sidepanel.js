import {
  DEFAULT_LLM_SETTINGS,
  LLM_INPUT_MAX_CHARS,
  LONG_MATERIAL_HARD_CAP_CHARS,
  createBookletDraftFromWorkingNotes,
  createWorkingNotesFromTranscript,
  createEpubFromBookletDraft,
  normalizeTranscriptInput,
  normalizeWorkingNotes,
} from "../shared/pipeline/runtime-neutral.js";
import { normalizeLlmBaseUrl, normalizeReasoningEffort } from "./llm-settings.js";
import { DEFAULT_PROMPTS } from "./prompts.js";
import {
  createLocalPipelineControllerCallbacks,
  handlePipelineControllerError,
  preparePipelineControllerRun,
} from "./pipeline-controller.js";
import {
  assertLaunchModeAvailable,
  getHostedBetaOptionLabel,
  getInitialLaunchMode,
  getSettingsModeHint,
  resolveLaunchModePolicy,
} from "./launch-mode-policy.js";
import { loadInternalBuildConfig } from "./internal-build-config.js";
import { createPipelineRuntimeState } from "./pipeline-runtime-state.js";
import {
  applyRestoredSnapshot,
  restoreHistoryEntryToWorkspace,
} from "./pipeline-restore-controller.js";
import { runHostedPipeline, runLocalPipeline } from "./pipeline-runner.js";
import {
  buildSourceFingerprint,
  derivePipelineTransitionPlan,
  isDerivedStateStale,
} from "./pipeline-state.js";
import { resolvePipelineStartRequest } from "./pipeline-run-request.js";
import { derivePipelineStepUiState, deriveRestoredPipelineUi } from "./restore-pipeline-ui.js";
import {
  buildSourceImportFeedbackState,
  buildSourceImportSuccessMessage,
  buildTranscriptFeedbackState,
} from "./input-feedback-state.js";
import {
  buildHistoryEntry,
  deriveDebugCaptureState,
  buildWorkspaceSnapshot,
  derivePipelineCompletionState,
  derivePipelineFailureState,
  deriveWorkspaceReopenMode,
  deriveRestoredWorkspaceState,
  normalizeArtifactSummary,
  persistableArtifactSummary,
} from "./workspace-snapshot.js";
import {
  buildSourceContextFromImport,
  importSourceFromUrl,
  isSourceImportUsableForUrl,
  normalizeImportedSource,
  normalizeSupportedSourceUrl,
} from "./source-import.js";
import {
  DEFAULT_ENTRY_MODE,
  deriveTranscriptMissingLayout,
  normalizeEntryMode,
  resolveRestoredEntryMode,
} from "./entry-mode-state.js";
import {
  inferTranscriptContentLanguage,
  normalizeInterfaceLanguage,
} from "../shared/interface-language.js";

const SETTINGS_KEY = "pte_settings_v2";
const WORKSPACE_KEY = "pte_workspace_v1";
const HISTORY_KEY = "pte_history_v1";
const ENTRY_MODE_KEY = "pendingEntryMode";
const ENTRY_MODE_UPDATED_AT_KEY = "pendingEntryModeUpdatedAt";
const DEVICE_ID_KEY = "pte_beta_device_id_v1";
const HISTORY_MAX_ENTRIES = 100;
const DEFAULT_LAUNCH_MODE = "local";
const DEFAULT_BETA_BACKEND_URL = "http://localhost:8080";
const SUPPORTED_TRANSCRIPT_FILE_EXTENSIONS = new Set(["txt"]);
let hostedBetaEnabled = false;
let debugCaptureEnabled = false;
let debugCaptureBackendUrl = "";
let defaultBetaBackendUrl = DEFAULT_BETA_BACKEND_URL;

const elements = {
  // Views
  viewInput: document.getElementById("view-input"),
  viewPipeline: document.getElementById("view-pipeline"),
  appTitle: document.getElementById("app-title"),
  sidepanelLangZh: document.getElementById("sidepanel-lang-zh"),
  sidepanelLangEn: document.getElementById("sidepanel-lang-en"),
  
  // Forms & Settings
  launchMode: document.getElementById("launch-mode"),
  betaBackendUrl: document.getElementById("beta-backend-url"),
  llmBaseUrl: document.getElementById("llm-base-url"),
  llmApiKey: document.getElementById("llm-api-key"),
  llmModel: document.getElementById("llm-model"),
  llmTemperature: document.getElementById("llm-temperature"),
  llmReasoningEffort: document.getElementById("llm-reasoning-effort"),
  saveSettings: document.getElementById("save-settings"),
  inspectTranscript: document.getElementById("inspect-transcript"),
  settingsFeedback: document.getElementById("settings-feedback"),
  form: document.getElementById("transcript-form"),
  entryModeCard: document.getElementById("entry-mode-card"),
  entryModeTabReady: document.getElementById("entry-mode-tab-ready"),
  entryModeTabHelper: document.getElementById("entry-mode-tab-helper"),
  entryModeEyebrow: document.getElementById("entry-mode-eyebrow"),
  entryModeTitle: document.getElementById("entry-mode-title"),
  entryModeCopy: document.getElementById("entry-mode-copy"),
  helperFlowPanel: document.getElementById("helper-flow-panel"),
  downloadAudio: document.getElementById("download-audio"),
  helperStep2Heading: document.getElementById("helper-step-2-heading"),
  helperStep1Slot: document.getElementById("helper-step-1-slot"),
  helperStep3Heading: document.getElementById("helper-step-3-heading"),
  helperStep3Copy: document.getElementById("helper-step-3-copy"),
  helperToolRow: document.getElementById("helper-tool-row"),
  helperStep4Heading: document.getElementById("helper-step-4-heading"),
  helperStep4Copy: document.getElementById("helper-step-4-copy"),
  helperStep4TranscriptSlot: document.getElementById("helper-step-4-transcript-slot"),
  standardSourceSlot: document.getElementById("standard-source-slot"),
  standardTranscriptSlot: document.getElementById("standard-transcript-slot"),
  sourceLinkCard: document.getElementById("source-link-card"),
  sourceLinkTitle: document.getElementById("source-link-title"),
  sourceLinkCopy: document.getElementById("source-link-copy"),
  downloadAudioCopy: document.getElementById("download-audio-copy"),
  importSource: document.getElementById("import-source"),
  sourceImportFeedback: document.getElementById("source-import-feedback"),
  sourceImportPanel: document.getElementById("source-import-panel"),
  transcriptField: document.getElementById("transcript-field"),
  transcriptFieldLabel: document.getElementById("transcript-field-label"),
  uploadTranscript: document.getElementById("upload-transcript"),
  uploadTranscriptInput: document.getElementById("upload-transcript-input"),
  transcriptFeedback: document.getElementById("transcript-feedback"),
  title: document.getElementById("title"),
  episodeUrl: document.getElementById("episode-url"),
  sourceImportSummary: document.getElementById("source-import-summary"),
  sourceTitleLabel: document.getElementById("source-title-label"),
  canonicalUrlLabel: document.getElementById("canonical-url-label"),
  shownotesLabel: document.getElementById("shownotes-label"),
  audioUrlLabel: document.getElementById("audio-url-label"),
  sourceTitle: document.getElementById("source-title"),
  canonicalEpisodeUrl: document.getElementById("canonical-episode-url"),
  sourceShownotes: document.getElementById("source-shownotes"),
  sourceAudioUrl: document.getElementById("source-audio-url"),
  transcriptText: document.getElementById("transcript-text"),
  
  // Pipeline Actions
  resetPipeline: document.getElementById("reset-pipeline"),
  pipelineTitle: document.getElementById("pipeline-title"),
  stepNotesTitle: document.getElementById("step-notes-title"),
  stepDraftTitle: document.getElementById("step-draft-title"),
  stepEpubTitle: document.getElementById("step-epub-title"),
  
  // Status Elements
  jobStatus: document.getElementById("job-status"),
  jobStage: document.getElementById("job-stage"),
  jobProgress: document.getElementById("job-progress"),
  meterFill: document.getElementById("meter-fill"),
  
  // Steps Elements
  steps: {
    notes: document.getElementById("step-notes"),
    draft: document.getElementById("step-draft"),
    epub: document.getElementById("step-epub"),
  },
  btns: {
    viewNotes: document.getElementById("btn-view-notes"),
    viewDraft: document.getElementById("btn-view-draft"),
  },
  epubContainer: document.getElementById("epub-download-container"),
  
  // Pipeline Utilities
  errorBox: document.getElementById("error-box"),
  errorMessage: document.getElementById("error-message"),
  errorActions: document.getElementById("error-actions"),
  inputErrorBox: document.getElementById("input-error-box"),
  inputErrorMessage: document.getElementById("input-error-message"),
  inputErrorActions: document.getElementById("input-error-actions"),
  betaQuotaBadge: document.getElementById("beta-quota-badge"),
  // Modals Content (Notes)
  normalizedTranscriptEmpty: document.getElementById("normalized-transcript-empty"),
  normalizedTranscriptPanel: document.getElementById("normalized-transcript-panel"),
  normalizedTranscriptStats: document.getElementById("normalized-transcript-stats"),
  normalizedTranscriptPreview: document.getElementById("normalized-transcript-preview"),
  normalizedTranscriptSegments: document.getElementById("normalized-transcript-segments"),

  // Modals Content (Notes)
  workingNotesEmpty: document.getElementById("working-notes-empty"),
  workingNotesPanel: document.getElementById("working-notes-panel"),
  workingNotesSummary: document.getElementById("working-notes-summary"),
  workingNotesSections: document.getElementById("working-notes-sections"),
  
  // Modals Content (Draft)
  bookletDraftEmpty: document.getElementById("booklet-draft-empty"),
  bookletDraftPanel: document.getElementById("booklet-draft-panel"),
  bookletDraftTitle: document.getElementById("booklet-draft-title"),
  bookletDraftSections: document.getElementById("booklet-draft-sections"),
  
  // History
  openHistoryBtn: document.getElementById("open-history"),
  historyEmpty: document.getElementById("history-empty"),
  historyList: document.getElementById("history-list"),
  
  // Prompt Editor Elements
  openPromptsBtn: document.getElementById("open-prompts"),
  prompts: {
    wnSystem: document.getElementById("prompt-wn-system"),
    wnUser: document.getElementById("prompt-wn-user"),
    draftSystem: document.getElementById("prompt-draft-system"),
    draftUser: document.getElementById("prompt-draft-user"),
  },

  // Process Modal
  processModalTitle: document.getElementById("process-modal-title"),
  processContent: document.getElementById("process-content"),
  processBtns: {
    notes: document.getElementById("btn-process-notes"),
    draft: document.getElementById("btn-process-draft"),
    epub: document.getElementById("btn-process-epub"),
  },

  // Modal Triggers
  modalOverlay: document.getElementById("modal-overlay"),
  openSettingsBtn: document.getElementById("open-settings"),
  closeModalBtns: document.querySelectorAll(".close-modal"),
  settingsModeHint: document.getElementById("settings-mode-hint"),
  launchModeHostedBetaOption: document.getElementById("launch-mode-hosted-beta"),
  betaBackendUrlRow: document.getElementById("beta-backend-url-row"),
  llmBaseUrlRow: document.getElementById("llm-base-url-row"),
  llmModelRow: document.getElementById("llm-model-row"),
  llmApiKeyRow: document.getElementById("llm-api-key-row"),
  llmAdvancedSettings: document.getElementById("llm-advanced-settings"),
};

const runtimeState = createPipelineRuntimeState();
let generatedArtifactUrls = [];
let workspaceSaveTimer = null;
let isPipelineRunning = false;
let currentSourceImport = null;
let derivedModelTitle = "";
let currentEntryMode = DEFAULT_ENTRY_MODE;
let autoImportTimer = null;
let lastAutoImportedSourceUrl = "";
let shouldFocusHelperTranscriptOnLoad = false;
let currentInterfaceLanguage = "zh-CN";
let lastContentLanguage = "zh-CN";

const interfaceCopy = {
  "zh-CN": {
    documentTitle: "小宇宙电子书转换器",
    appTitle: "小宇宙电子书转换器",
    historyAriaLabel: "历史记录",
    promptsAriaLabel: "当前 Prompt（只读）",
    settingsAriaLabel: "设置",
    transcriptFieldLabel: "粘贴逐字稿",
    uploadTranscript: "上传逐字稿文档",
    sourceImportSummary: "来源信息（自动填充）",
    sourceTitleLabel: "来源标题",
    canonicalUrlLabel: "小宇宙链接",
    shownotesLabel: "节目说明",
    audioUrlLabel: "音频链接（若有）",
    episodeUrlPlaceholder: "粘贴小宇宙单集链接",
    transcriptPlaceholder: "粘贴完整逐字稿，或上传 .txt 逐字稿文档",
    sourceReadonlyPlaceholder: "导入后自动填充",
    inspectTranscript: "检查内容",
    startPipeline: "生成EPUB电子书",
    prepareTranscript: "先补充逐字稿",
    pipelineTitle: "生成进度",
    resetPipeline: "返回修改",
    stepNotesTitle: "整理内容要点",
    stepDraftTitle: "生成电子书草稿",
    stepEpubTitle: "导出电子书",
    helperTitle: "我只有来源链接",
    helperSourceStep: "第 1 步：粘贴小宇宙链接",
    helperSourceCopyEmpty: "粘贴小宇宙单集链接，系统会自动导入来源信息，提高生成电子书质量",
    helperSourceTypedPodcast: "粘贴小宇宙单集链接，系统会自动导入来源信息，提高生成电子书质量",
    helperStep2Podcast: "第 2 步：下载音频",
    helperStep3Podcast: "第 3 步：上传音频并转文字",
    helperStep4Podcast: "第 4 步：粘贴或上传逐字稿",
    helperStep4PodcastCopy: "可以直接粘贴文字，也可以上传 .txt 逐字稿文档。",
    downloadAudio: "下载音频",
    downloadAudioReady: "音频链接已经就绪，现在可以直接下载音频文件。",
    downloadAudioMissingImported: "已导入来源信息，但这期还没有可下载的音频链接。",
    downloadAudioMissingEmpty: "导入播客链接成功后，就可以下载音频文件。",
    transcriptReadyTitle: "我有逐字稿",
    transcriptReadyCopy: "点击切换不同开始方式",
    sourceLinkOptional: "第 1 步：小宇宙链接（可选）",
    sourceLinkTypedPodcast: "粘贴小宇宙单集链接，系统会自动导入来源信息，提高生成电子书质量",
    sourceLinkEmpty: "粘贴小宇宙单集链接，系统会自动导入来源信息，提高生成电子书质量",
    importSourceLoading: "导入中…",
    importSourceReady: "导入链接",
    importSourceDone: "已导入",
    historyDividerPinned: "已收藏",
    historyDividerAll: "全部",
    historyDividerHistory: "历史记录",
    idleStatus: "待命",
  },
  en: {
    documentTitle: "Podcast to EPUB",
    appTitle: "Podcasts to EPUB",
    historyAriaLabel: "History",
    promptsAriaLabel: "Current prompt (read-only)",
    settingsAriaLabel: "Settings",
    transcriptFieldLabel: "Transcript",
    uploadTranscript: "Upload transcript file",
    sourceImportSummary: "Source info (auto-filled)",
    sourceTitleLabel: "Source title",
    canonicalUrlLabel: "Source URL",
    shownotesLabel: "Shownotes / video description / notes",
    audioUrlLabel: "Audio URL (if available)",
    episodeUrlPlaceholder: "Paste a Xiaoyuzhou episode link",
    transcriptPlaceholder: "Paste the full transcript, or upload a .txt transcript file",
    sourceReadonlyPlaceholder: "Auto-filled after import",
    switchEntryMode: "Switch path",
    inspectTranscript: "Inspect transcript",
    startPipeline: "Generate EPUB",
    prepareTranscript: "Prepare transcript first",
    pipelineTitle: "Generation progress",
    resetPipeline: "Back to edit",
    stepNotesTitle: "Extract working notes",
    stepDraftTitle: "Write booklet draft",
    stepEpubTitle: "Export EPUB",
    helperTitle: "I only have a source link",
    helperSourceStep: "Step 1: Import source link",
    helperSourceCopyEmpty: "Supports Xiaoyuzhou single-episode links. After import, the extension fills source info.",
    helperSourceTypedPodcast: "You entered a Xiaoyuzhou episode link. After import, the extension will fill title, shownotes, and audio URL.",
    helperStep2Podcast: "Step 2: Download audio",
    helperStep3Podcast: "Step 3: Upload audio and transcribe it",
    helperStep4Podcast: "Step 4: Paste the transcript and generate the ebook",
    helperStep4PodcastCopy: "Paste the transcript text directly, or upload a .txt transcript file.",
    downloadAudio: "Download audio",
    downloadAudioReady: "The audio URL is ready, so you can download the audio file now.",
    downloadAudioMissingImported: "Source info is imported, but no downloadable audio URL was found for this item yet.",
    downloadAudioMissingEmpty: "After source import succeeds, you can download the audio file here.",
    transcriptReadyTitle: "I already have a transcript",
    transcriptReadyCopy: "Adding a source link usually improves the title, context, and intro section.",
    sourceLinkOptional: "Source link (optional)",
    sourceLinkTypedPodcast: "You entered a Xiaoyuzhou episode link. Click “Import source” to fill title, shownotes, and source info.",
    sourceLinkEmpty: "Supports Xiaoyuzhou single-episode links. Importing a source can fill title, shownotes, and audio URL.",
    importSourceLoading: "Importing...",
    importSourceReady: "Import source",
    importSourceDone: "Imported",
    historyDividerPinned: "Pinned",
    historyDividerAll: "All",
    historyDividerHistory: "History",
    idleStatus: "Idle",
  },
};

const STEP_TITLES = {
  notes: "内容要点生成过程",
  draft: "电子书草稿生成过程",
  epub: "电子书导出过程",
};

// -----------------------------------------------------------------------------
// Modals & Navigation
// -----------------------------------------------------------------------------
function openModal(modalId) {
  elements.modalOverlay.classList.remove("hidden");
  document.getElementById(modalId).classList.add("open");
}

function closeAllModals() {
  elements.modalOverlay.classList.add("hidden");
  document.querySelectorAll(".modal-panel").forEach(panel => {
    panel.classList.remove("open");
  });
}

function switchView(viewName) {
  if (viewName === "pipeline") {
    elements.viewInput.classList.remove("active-view");
    elements.viewInput.classList.add("hidden-view");
    elements.viewPipeline.classList.remove("hidden-view");
    elements.viewPipeline.classList.add("active-view");
  } else {
    elements.viewPipeline.classList.remove("active-view");
    elements.viewPipeline.classList.add("hidden-view");
    elements.viewInput.classList.remove("hidden-view");
    elements.viewInput.classList.add("active-view");
  }
}

function getInterfaceCopy() {
  return interfaceCopy[currentInterfaceLanguage] || interfaceCopy["zh-CN"];
}

function getCurrentContentLanguage() {
  const inferred = inferTranscriptContentLanguage(elements.transcriptText?.value || "", lastContentLanguage);
  lastContentLanguage = inferred;
  return inferred;
}

function applyInterfaceLanguage(language) {
  currentInterfaceLanguage = normalizeInterfaceLanguage(language);
  const copy = getInterfaceCopy();

  document.documentElement.lang = currentInterfaceLanguage;
  document.title = copy.documentTitle;
  elements.appTitle.textContent = copy.appTitle;
  elements.openHistoryBtn.setAttribute("aria-label", copy.historyAriaLabel);
  elements.openPromptsBtn?.setAttribute("aria-label", copy.promptsAriaLabel);
  elements.openSettingsBtn.setAttribute("aria-label", copy.settingsAriaLabel);
  elements.transcriptFieldLabel.textContent = copy.transcriptFieldLabel;
  elements.uploadTranscript.textContent = copy.uploadTranscript;
  elements.sourceImportSummary.textContent = copy.sourceImportSummary;
  elements.sourceTitleLabel.textContent = copy.sourceTitleLabel;
  elements.canonicalUrlLabel.textContent = copy.canonicalUrlLabel;
  elements.shownotesLabel.textContent = copy.shownotesLabel;
  elements.audioUrlLabel.textContent = copy.audioUrlLabel;
  elements.episodeUrl.placeholder = copy.episodeUrlPlaceholder;
  elements.transcriptText.placeholder = copy.transcriptPlaceholder;
  elements.sourceTitle.placeholder = copy.sourceReadonlyPlaceholder;
  elements.canonicalEpisodeUrl.placeholder = copy.sourceReadonlyPlaceholder;
  elements.sourceShownotes.placeholder = copy.sourceReadonlyPlaceholder;
  elements.sourceAudioUrl.placeholder = copy.sourceReadonlyPlaceholder;
  if (elements.inspectTranscript) {
    elements.inspectTranscript.textContent = copy.inspectTranscript;
  }
  elements.saveSettings.textContent = "保存设置";
  elements.pipelineTitle.textContent = copy.pipelineTitle;
  elements.resetPipeline.textContent = copy.resetPipeline;
  elements.stepNotesTitle.textContent = copy.stepNotesTitle;
  elements.stepDraftTitle.textContent = copy.stepDraftTitle;
  elements.stepEpubTitle.textContent = copy.stepEpubTitle;
  if (["待命", "Idle"].includes(String(elements.jobStatus.textContent || "").trim())) {
    elements.jobStatus.textContent = copy.idleStatus;
  }
  setImportSourceButtonState(elements.importSource?.dataset.state || "idle");
  renderEntryModeUi();
}

// -----------------------------------------------------------------------------
// Helpers
// -----------------------------------------------------------------------------
function sanitizeGeneratedTitle(rawTitle) {
  return String(rawTitle || "")
    .replace(/^\s*(?:>\s*)?[#]{1,6}\s*/, "")
    .replace(/^\s*[\-*•]\s*/, "")
    .replace(/^\s*[\*_"'`~]{1,3}\s*/, "")
    .replace(/\s*[\*_"'`~]{1,3}\s*$/, "")
    .replace(/^\s*[\s:：\-，,。.!！?？]+/, "")
    .replace(/\s*[_\-–—|｜]?\s*(?:原文|全文|逐字稿|transcript)\s*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizePlainText(text) {
  return String(text || "").replace(/\r\n?/g, "\n").trim();
}

function getFileExtension(filename = "") {
  const match = String(filename || "").trim().toLowerCase().match(/\.([a-z0-9]+)$/);
  return match?.[1] || "";
}

function isLikelyGarbledText(text) {
  return String(text || "").includes("\uFFFD");
}

async function extractTranscriptTextFromFile(file) {
  const extension = getFileExtension(file?.name);
  if (!SUPPORTED_TRANSCRIPT_FILE_EXTENSIONS.has(extension)) {
    throw new Error(currentInterfaceLanguage === "en" ? "Only .txt transcript files are supported right now." : "暂时只支持 .txt 文件");
  }

  let rawText = "";
  try {
    rawText = await file.text();
  } catch (_error) {
    throw new Error("逐字稿文件读取失败，请重试或改用粘贴文本");
  }

  if (!rawText.trim()) {
    throw new Error("这个文件里没有读到可用的逐字稿内容");
  }

  if (isLikelyGarbledText(rawText)) {
    throw new Error("逐字稿文件读取失败，请确认文件编码是 UTF-8，或改用粘贴文本");
  }

  const normalizedText = normalizePlainText(rawText);

  if (!normalizedText.trim()) {
    throw new Error("这个文件里没有读到可用的逐字稿内容");
  }

  return normalizedText;
}

async function importTranscriptFile(file) {
  const transcriptText = await extractTranscriptTextFromFile(file);
  elements.transcriptText.value = transcriptText;
  elements.transcriptText.dispatchEvent(new Event("input", { bubbles: true }));
}

function isBadGeneratedTitle(line) {
  const candidate = sanitizeGeneratedTitle(line);
  if (!candidate) {
    return true;
  }
  if (/^\d{4}[-年/.]\d{1,2}[-月/.]\d{1,2}(?:日)?$/.test(candidate)) {
    return true;
  }
  if (/^(keywords|transcript)$/i.test(candidate)) {
    return true;
  }
  if (/^(speaker\s*\d+|发言人\s*\d+)$/i.test(candidate)) {
    return true;
  }
  if (/^(大家好|欢迎收听|我是|hello|hi)\b/i.test(candidate)) {
    return true;
  }
  if (/(哈){2,}|哈哈|呵呵|嘿嘿|哎呀|哎哟|诶|欸/i.test(candidate)) {
    return true;
  }
  if (/[?？]$/.test(candidate)) {
    return true;
  }
  if (/(对不起|不要这样说话|录过吗)/.test(candidate)) {
    return true;
  }
  const keywordParts = candidate
    .replace(/^[^:：]*[:：]\s*/, "")
    .split(/[\/｜|]/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (keywordParts.length >= 3 && keywordParts.every((item) => item.length <= 8 && !/[。.!！?？]/.test(item))) {
    return true;
  }
  if (/^这期我们厉害了[。.!！?？]?$/i.test(candidate)) {
    return true;
  }
  if (/[。.!！]$/.test(candidate) && !/[：:｜|《》]/.test(candidate)) {
    return true;
  }
  return candidate.length < 6;
}

function isLikelyGreetingPreamble(line) {
  return /((?:^|[\s，,。.!！?？])(hello|hi)(?:$|[\s，,。.!！?？])|大家好|欢迎收听|我是|在你听这期|想跟大家说|先跟大家说)/i.test(
    String(line || ""),
  );
}

function extractKeywordBasedTitle(transcript) {
  const text = String(transcript || "");
  const match = text.match(/keywords\s*:\s*([\s\S]*?)\btranscript\s*:/i);
  if (!match || !match[1]) return "";
  const parts = match[1].split(/[\n、，,]/).map(item => sanitizeGeneratedTitle(item)).filter(item => item.length >= 2);
  if (!parts.length) return "";
  return `圆桌讨论：${parts.slice(0, 3).join(" / ")}`.slice(0, 120);
}

function autoGenerateTitle(transcript) {
  const body = String(transcript || "").replace(/^.*?transcript\s*:/is, "");
  const lines = body.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  for (const rawLine of lines) {
    if (/^(keywords|transcript)\s*:?$/i.test(rawLine)) continue;
    if (/^\d{4}-\d{2}-\d{2}/.test(rawLine) && /cst|h\s*\d+\s*min/i.test(rawLine)) continue;
    if (/^\d{4}年\d{1,2}月\d{1,2}日(?:\s+\d{1,2}:\d{2})?$/.test(rawLine)) continue;
    const keywordParts = rawLine.split(/[、,，]/).map(part => part.trim()).filter(Boolean);
    if (keywordParts.length >= 8 && !/[。.!?！？]/.test(rawLine)) continue;
    const cleaned = sanitizeGeneratedTitle(rawLine)
      .replace(/^(speaker\s*\d+|host|guest|主持人|嘉宾)\s*[0-9:：\s-]*[:：-]?\s*/i, "")
      .replace(/\b\d{1,2}:\d{2}(?::\d{2})?\b/g, "").trim();
    if (cleaned.length >= 6 && isLikelyGreetingPreamble(cleaned) && cleaned.length > 20) continue;
    if (!isBadGeneratedTitle(cleaned)) return cleaned.slice(0, 120);
  }
  const keywordTitle = extractKeywordBasedTitle(transcript);
  if (keywordTitle) return keywordTitle;
  return `播客笔记 ${new Date().toISOString().slice(0, 10)}`;
}

function setErrorState(boxEl, messageEl, actionsEl, message, actions = []) {
  if (!boxEl) {
    return;
  }
  boxEl.hidden = false;
  if (messageEl) {
    messageEl.textContent = message;
  } else {
    boxEl.textContent = message;
  }
  if (!actionsEl) {
    return;
  }
  actionsEl.innerHTML = "";
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ghost small";
    button.textContent = action.label;
    button.addEventListener("click", action.onClick);
    actionsEl.appendChild(button);
  }
}

function clearErrorState(boxEl, messageEl, actionsEl) {
  if (!boxEl) {
    return;
  }
  boxEl.hidden = true;
  if (messageEl) {
    messageEl.textContent = "";
  } else {
    boxEl.textContent = "";
  }
  if (actionsEl) {
    actionsEl.innerHTML = "";
  }
}

function renderError(message, { surface = "auto", actions = [] } = {}) {
  const showInInput =
    surface === "input" ||
    (surface === "auto" &&
      elements.viewInput.classList.contains("active-view") &&
      !elements.viewPipeline.classList.contains("active-view"));

  if (showInInput) {
    setErrorState(elements.inputErrorBox, elements.inputErrorMessage, elements.inputErrorActions, message, actions);
    clearErrorState(elements.errorBox, elements.errorMessage, elements.errorActions);
    return;
  }

  setErrorState(elements.errorBox, elements.errorMessage, elements.errorActions, message, actions);
  clearErrorState(elements.inputErrorBox, elements.inputErrorMessage, elements.inputErrorActions);
}

function clearError() {
  clearErrorState(elements.errorBox, elements.errorMessage, elements.errorActions);
  clearErrorState(elements.inputErrorBox, elements.inputErrorMessage, elements.inputErrorActions);
}

function renderSourceImportFeedback(message, tone = "muted") {
  if (!elements.sourceImportFeedback) {
    return;
  }
  const text = String(message || "").trim();
  elements.sourceImportFeedback.textContent = text;
  elements.sourceImportFeedback.classList.remove("success", "error");
  if (tone === "success") {
    elements.sourceImportFeedback.classList.add("success");
  } else if (tone === "error") {
    elements.sourceImportFeedback.classList.add("error");
  }
}

function clearSourceImportFeedback() {
  renderSourceImportFeedback("");
}

function renderTranscriptFeedback(message, tone = "muted") {
  if (!elements.transcriptFeedback) {
    return;
  }
  const text = String(message || "").trim();
  elements.transcriptFeedback.textContent = text;
  elements.transcriptFeedback.classList.remove("success", "error");
  if (tone === "success") {
    elements.transcriptFeedback.classList.add("success");
  } else if (tone === "error") {
    elements.transcriptFeedback.classList.add("error");
  }
}

function renderTranscriptFieldState({ entryMode, hasTranscript }) {
  const feedbackState = buildTranscriptFeedbackState({
    phase: hasTranscript ? "ready" : "idle",
    entryMode,
    interfaceLanguage: currentInterfaceLanguage,
  });
  renderTranscriptFeedback(feedbackState.message, feedbackState.tone);
}

function setSourceImportPanelVisibility(forceVisible = false) {
  if (!elements.sourceImportPanel) {
    return;
  }
  const shouldShow = true;
  elements.sourceImportPanel.hidden = !shouldShow;
  if (!shouldShow) {
    elements.sourceImportPanel.open = false;
  }
}

function writeSourceImportFields(sourceImport) {
  const normalized = normalizeImportedSource(sourceImport);
  elements.sourceTitle.value = normalized?.sourceTitle || "";
  elements.canonicalEpisodeUrl.value = normalized?.canonicalEpisodeUrl || "";
  elements.sourceShownotes.value = normalized?.shownotesText || "";
  elements.sourceAudioUrl.value = normalized?.audioUrl || "";
}

function getCurrentSourceImport() {
  return normalizeImportedSource(currentSourceImport);
}

function getBaseGeneratedTitle() {
  return getCurrentSourceImport()?.sourceTitle || autoGenerateTitle(elements.transcriptText.value);
}

function getResolvedDisplayTitle() {
  const transcriptText = String(elements.transcriptText.value || "").trim();
  const autoTitle = transcriptText ? autoGenerateTitle(transcriptText) : "";
  return (
    getCurrentSourceImport()?.sourceTitle ||
    autoTitle ||
    sanitizeGeneratedTitle(derivedModelTitle) ||
    runtimeState.getBookletDraft()?.title ||
    runtimeState.getWorkingNotes()?.title ||
    "播客笔记"
  );
}

function renderResolvedTitlePreview() {
  return;
}

function renderSourceImportPanelState() {
  const sourceImport = getCurrentSourceImport();
  void sourceImport;
}

function setImportSourceButtonState(state = "idle") {
  if (!elements.importSource) {
    return;
  }
  const copy = getInterfaceCopy();
  const nextState = ["idle", "loading", "success"].includes(state) ? state : "idle";
  elements.importSource.dataset.state = nextState;
  elements.importSource.disabled = nextState === "loading";
  if (nextState === "loading") {
    elements.importSource.textContent = copy.importSourceLoading;
    return;
  }
  if (nextState === "success") {
    elements.importSource.textContent = copy.importSourceDone;
    return;
  }
  elements.importSource.textContent = copy.importSourceReady;
}

function clearAutoImportState() {
  if (autoImportTimer) {
    clearTimeout(autoImportTimer);
    autoImportTimer = null;
  }
  lastAutoImportedSourceUrl = "";
}

function placeElementInSlot(element, slot) {
  if (!element || !slot || element.parentElement === slot) {
    return;
  }
  slot.appendChild(element);
}

function renderWorkflowLayout(entryMode, { useHelperFlowLayout = false } = {}) {
  const useHelperLayout = entryMode === "transcript_missing" && useHelperFlowLayout;
  if (elements.helperFlowPanel) {
    elements.helperFlowPanel.hidden = !useHelperLayout;
  }
  if (useHelperLayout) {
    elements.standardSourceSlot.hidden = true;
    elements.standardTranscriptSlot.hidden = true;
    elements.transcriptField.hidden = false;
    placeElementInSlot(elements.sourceLinkCard, elements.helperStep1Slot);
    placeElementInSlot(elements.transcriptField, elements.helperStep4TranscriptSlot);
    return;
  }
  elements.standardSourceSlot.hidden = false;
  elements.standardTranscriptSlot.hidden = false;
  if (elements.transcriptField) {
    elements.transcriptField.hidden = false;
  }
  placeElementInSlot(elements.sourceLinkCard, elements.standardSourceSlot);
  placeElementInSlot(elements.transcriptField, elements.standardTranscriptSlot);
}

function setEntryModeTabs(entryMode) {
  const isReady = entryMode !== "transcript_missing";
  elements.entryModeTabReady?.classList.toggle("active", isReady);
  elements.entryModeTabReady?.setAttribute("aria-pressed", isReady ? "true" : "false");
  elements.entryModeTabHelper?.classList.toggle("active", !isReady);
  elements.entryModeTabHelper?.setAttribute("aria-pressed", !isReady ? "true" : "false");
}

function getEntryMode() {
  return currentEntryMode || DEFAULT_ENTRY_MODE;
}

function setEntryMode(nextMode, { persist = false } = {}) {
  currentEntryMode = normalizeEntryMode(nextMode);
  renderEntryModeUi();
  if (persist) {
    scheduleWorkspaceSave();
  }
}

function inferSourceTypeFromUrl(sourceUrl) {
  const raw = String(sourceUrl || "").trim();
  if (!raw) {
    return "";
  }
  try {
    const parsed = new URL(raw);
    if (/(^|\.)xiaoyuzhoufm\.com$/i.test(parsed.hostname)) {
      return "xiaoyuzhou_episode";
    }
  } catch (_error) {
    return "";
  }
  return "";
}

function resolveCurrentSourceType(sourceImport, sourceUrl = "") {
  return sourceImport?.sourceType || inferSourceTypeFromUrl(sourceUrl) || "xiaoyuzhou_episode";
}

function isImportableSourceUrl(sourceUrl) {
  try {
    return Boolean(normalizeSupportedSourceUrl(sourceUrl));
  } catch (_error) {
    return false;
  }
}

function renderEntryModeUi() {
  const copy = getInterfaceCopy();
  const entryMode = getEntryMode();
  const hasTranscript = Boolean(String(elements.transcriptText.value || "").trim());
  const sourceImport = getCurrentSourceImport();
  const currentSourceUrl = elements.episodeUrl.value.trim();
  const hasTypedSourceUrl = Boolean(currentSourceUrl);
  const hasImportedSource = Boolean(
    sourceImport?.sourceTitle ||
      sourceImport?.canonicalEpisodeUrl ||
      sourceImport?.shownotesText ||
      sourceImport?.audioUrl ||
      sourceImport?.transcriptText,
  );
  const hasAudio = Boolean(sourceImport?.audioUrl);
  const sourceType = resolveCurrentSourceType(sourceImport, currentSourceUrl);
  const hasImportedTranscript = Boolean(sourceImport?.transcriptText);
  const transcriptMissingLayout = deriveTranscriptMissingLayout({
    sourceType,
    hasImportedSource,
    hasImportedTranscript,
  });
  const startPipelineButton = elements.form.querySelector("#start-pipeline");

  if (elements.entryModeCard) {
    elements.entryModeCard.dataset.entryMode = entryMode;
  }
  setEntryModeTabs(entryMode);
  renderWorkflowLayout(entryMode, { useHelperFlowLayout: transcriptMissingLayout.useHelperFlowLayout });
  renderTranscriptFieldState({ entryMode, hasTranscript });
  elements.entryModeCopy.textContent = copy.transcriptReadyCopy;
  elements.entryModeEyebrow.hidden = true;
  elements.entryModeTitle.hidden = true;
  if (elements.inspectTranscript) {
    elements.inspectTranscript.hidden = true;
  }

  if (entryMode === "transcript_missing") {
    elements.sourceLinkTitle.textContent = copy.helperSourceStep;
    elements.sourceLinkCopy.textContent = hasTypedSourceUrl ? copy.helperSourceTypedPodcast : copy.helperSourceCopyEmpty;
    elements.sourceLinkCard.classList.add("workflow-step-card-shared");
    setImportSourceButtonState(hasImportedSource ? "success" : "idle");
    elements.helperToolRow.hidden = false;
    if (elements.inspectTranscript) {
      elements.inspectTranscript.disabled = !hasTranscript;
    }
    startPipelineButton.disabled = !hasTranscript;
    startPipelineButton.textContent = hasTranscript ? copy.startPipeline : copy.prepareTranscript;
    return;
  }

  elements.sourceLinkTitle.textContent = copy.sourceLinkOptional;
  if (hasTypedSourceUrl) {
    elements.sourceLinkCopy.textContent = copy.sourceLinkTypedPodcast;
  } else {
    elements.sourceLinkCopy.textContent = copy.sourceLinkEmpty;
  }
  elements.sourceLinkCard.classList.add("workflow-step-card-shared");
  setImportSourceButtonState(hasImportedSource ? "success" : "idle");
  if (elements.inspectTranscript) {
    elements.inspectTranscript.disabled = !hasTranscript;
  }
  startPipelineButton.disabled = !hasTranscript;
  startPipelineButton.textContent = copy.startPipeline;
}

function buildAudioDownloadFilename(sourceImport) {
  const baseName = String(
    sourceImport?.sourceTitle ||
      elements.sourceTitle.value ||
      elements.title.value ||
      "podcast-audio",
  )
    .trim()
    .replace(/[\\/:*?"<>|]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 120);

  try {
    const pathname = new URL(sourceImport?.audioUrl || "").pathname;
    const extension = pathname.match(/\.(mp3|m4a|mp4|aac|wav|flac)(?:$|\?)/i)?.[1] || "mp3";
    return `${baseName || "podcast-audio"}.${extension}`;
  } catch (_error) {
    return `${baseName || "podcast-audio"}.mp3`;
  }
}

function canCaptureDebugBundle(runtimeSnapshot = null) {
  const snapshot = runtimeSnapshot || runtimeState.read();
  return Boolean(
    snapshot?.normalizedTranscript ||
      snapshot?.workingNotes ||
      snapshot?.bookletDraft,
  );
}

function buildDebugBundle(runtimeSnapshot = null) {
  const snapshot = runtimeSnapshot || runtimeState.read();
  const sourceImport = normalizeImportedSource(currentSourceImport);
  const transcriptText = String(elements.transcriptText?.value || sourceImport?.transcriptText || "").trim();
  const { transcriptText: _ignoredTranscript, ...sourceMeta } = sourceImport || {};
  const manifest = globalThis.chrome?.runtime?.getManifest?.();
  return {
    generated_at: new Date().toISOString(),
    app: {
      name: manifest?.name || "Podcast to EPUB",
      version: manifest?.version || "",
    },
    environment: {
      interface_language: currentInterfaceLanguage,
      content_language: lastContentLanguage,
      entry_mode: currentEntryMode,
    },
    source_import: sourceMeta,
    transcript_text: transcriptText,
    normalized_transcript: snapshot?.normalizedTranscript || null,
    working_notes: snapshot?.workingNotes || null,
    booklet_draft: snapshot?.bookletDraft || null,
    step_stages: snapshot?.stepStages || runtimeState.getStepStages(),
    artifact_summary: snapshot?.artifactSummary || runtimeState.getArtifactSummary(),
  };
}

async function persistDebugBundle(runtimeSnapshot = null) {
  if (!debugCaptureEnabled || !canCaptureDebugBundle(runtimeSnapshot)) {
    return;
  }
  const baseUrl = debugCaptureBackendUrl || defaultBetaBackendUrl;
  if (!baseUrl) {
    return;
  }
  const payload = buildDebugBundle(runtimeSnapshot);
  try {
    await fetch(`${baseUrl}/debug/pipeline-snapshot`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.warn("Debug bundle capture failed.", error);
  }
}

async function downloadCurrentSourceAudio() {
  const sourceImport = getCurrentSourceImport();
  const audioUrl = String(sourceImport?.audioUrl || "").trim();
  if (!audioUrl) {
    throw new Error("还没有可下载的音频链接。请先导入播客来源。");
  }
  if (!globalThis.chrome?.downloads?.download) {
    throw new Error("当前扩展环境不支持音频下载。");
  }
  const filename = buildAudioDownloadFilename(sourceImport);
  await chrome.downloads.download({
    url: audioUrl,
    filename,
    saveAs: true,
  });
}

function setCurrentSourceImport(sourceImport, { openPanel = false } = {}) {
  currentSourceImport = normalizeImportedSource(sourceImport);
  writeSourceImportFields(currentSourceImport);
  setSourceImportPanelVisibility(openPanel || Boolean(currentSourceImport));
  if (openPanel && elements.sourceImportPanel) {
    elements.sourceImportPanel.open = true;
  }
  renderResolvedTitlePreview();
  renderSourceImportPanelState();
  renderEntryModeUi();
  return currentSourceImport;
}

function clearCurrentSourceImport({ preserveFeedback = false } = {}) {
  currentSourceImport = null;
  writeSourceImportFields(null);
  setSourceImportPanelVisibility(false);
  if (!preserveFeedback) {
    clearSourceImportFeedback();
  }
  renderResolvedTitlePreview();
  renderSourceImportPanelState();
  renderEntryModeUi();
}

function syncCurrentSourceImportFromFields() {
  const normalized = normalizeImportedSource({
    sourceType: resolveCurrentSourceType(currentSourceImport, elements.episodeUrl.value),
    sourceUrl: elements.episodeUrl.value.trim() || currentSourceImport?.sourceUrl || "",
    canonicalEpisodeUrl: elements.canonicalEpisodeUrl.value.trim(),
    sourceTitle: elements.sourceTitle.value.trim(),
    shownotesText: elements.sourceShownotes.value,
    audioUrl: elements.sourceAudioUrl.value.trim(),
    transcriptText: currentSourceImport?.transcriptText || "",
    transcriptStatus: currentSourceImport?.transcriptStatus || "",
    importedAt: currentSourceImport?.importedAt || new Date().toISOString(),
  });
  currentSourceImport = normalized;
  setSourceImportPanelVisibility(Boolean(currentSourceImport));
  renderResolvedTitlePreview();
  renderSourceImportPanelState();
  renderEntryModeUi();
  return currentSourceImport;
}

async function readPendingEntryMode() {
  const stored = await getStorageArea().get([ENTRY_MODE_KEY, ENTRY_MODE_UPDATED_AT_KEY]);
  const pending = stored[ENTRY_MODE_KEY];
  if (pending !== "transcript_missing" && pending !== "transcript_ready") {
    return null;
  }
  return pending;
}

function revokeArtifactUrls() {
  for (const url of generatedArtifactUrls) URL.revokeObjectURL(url);
  generatedArtifactUrls = [];
}

function normalizeBackendBaseUrl(input) {
  const baseUrl = String(input || defaultBetaBackendUrl || DEFAULT_BETA_BACKEND_URL).trim().replace(/\/$/, "");
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch (_error) {
    throw new Error("托管后端地址不是合法网址。");
  }
  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("托管后端地址只支持 http 或 https。");
  }
  return baseUrl;
}

function getOriginPermissionPattern(baseUrl) {
  const parsed = new URL(baseUrl);
  return `${parsed.origin}/*`;
}

async function ensureUrlOriginPermission(targetUrl, { interactive = false, label = "这个域名" } = {}) {
  let parsed;
  try {
    parsed = new URL(String(targetUrl || "").trim());
  } catch (_error) {
    throw new Error(`${label}不是合法网址。`);
  }
  const pattern = getOriginPermissionPattern(parsed.toString());
  const permissionsApi = globalThis.chrome?.permissions;
  if (!permissionsApi?.contains) {
    throw new Error("当前 Chrome 扩展环境不支持动态域名授权。");
  }
  const hasPermission = await permissionsApi.contains({ origins: [pattern] });
  if (hasPermission) {
    return;
  }
  if (!interactive) {
    throw new Error(`当前扩展还没有访问 ${parsed.origin} 的权限。请先导入一次并在 Chrome 授权弹窗里允许这个域名。`);
  }
  let granted = false;
  try {
    granted = await permissionsApi.request({ origins: [pattern] });
  } catch (_error) {
    granted = false;
  }
  if (!granted) {
    throw new Error(`没有拿到 ${parsed.origin} 的访问权限。请重试并在 Chrome 授权弹窗里允许这个域名。`);
  }
}

async function ensureBackendOriginPermission(baseUrl, { interactive = false } = {}) {
  try {
    await ensureUrlOriginPermission(baseUrl, { interactive, label: "托管后端地址" });
  } catch (error) {
    if (!interactive && error instanceof Error && /还没有访问/.test(error.message)) {
      throw new Error(`当前扩展还没有访问 ${new URL(baseUrl).origin} 的权限。请打开设置并重新保存一次，以授权这个后端域名。`);
    }
    throw error;
  }
}

function isMissingOriginPermissionError(error) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /还没有访问 .* 权限/.test(message) || /没有拿到 .*访问权限/.test(message);
}

function getLaunchMode(value) {
  return value === "hosted_beta" ? "hosted_beta" : DEFAULT_LAUNCH_MODE;
}

function isHostedBetaMode(settingsLike) {
  return getLaunchMode(settingsLike?.launchMode) === "hosted_beta";
}

function getExtensionVersion() {
  try {
    return chrome?.runtime?.getManifest?.().version || "0.1.1";
  } catch (_error) {
    return "0.1.1";
  }
}

function generateDeviceId() {
  return `dev_${crypto.randomUUID()}`;
}

async function getOrCreateDeviceId() {
  const storage = getStorageArea();
  const stored = await storage.get([DEVICE_ID_KEY]);
  const existing = String(stored[DEVICE_ID_KEY] || "").trim();
  if (existing) {
    return existing;
  }
  const created = generateDeviceId();
  await storage.set({ [DEVICE_ID_KEY]: created });
  return created;
}

async function postJson(url, payload) {
  let response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (_error) {
    throw new Error("无法连接 Beta backend。请确认服务已启动，且 host_permissions 已允许当前域名。");
  }

  let data = null;
  try {
    data = await response.json();
  } catch (_error) {
    data = null;
  }

  if (!response.ok) {
    const message = data?.error?.message || `请求失败（HTTP ${response.status}）`;
    const error = new Error(message);
    error.code = data?.error?.code || `HTTP_${response.status}`;
    error.status = response.status;
    throw error;
  }

  return data;
}

function renderBetaStatusMessage(message, { tone = "muted" } = {}) {
  void message;
  void tone;
}

function clearBetaQuotaUi() {
  elements.betaQuotaBadge.hidden = true;
  elements.betaQuotaBadge.textContent = "剩余免费转录点数 --";
}

function renderBetaQuotaState(snapshot) {
  const quota = snapshot?.quota;
  if (!quota) {
    elements.betaQuotaBadge.hidden = false;
    elements.betaQuotaBadge.textContent = "剩余免费转录点数 --";
    return;
  }
  const remaining = Number(quota.remaining_today || 0);
  const limit = Number(quota.limit_per_day || 0);
  const completed = Number(quota.completed_today || 0);
  const badgeText =
    remaining > 0
      ? `剩余免费转录点数 ${remaining}/${limit}`
      : `剩余免费转录点数 0/${limit || completed}`;
  elements.betaQuotaBadge.hidden = false;
  elements.betaQuotaBadge.textContent = badgeText;
}

async function fetchBetaBootstrap(settings) {
  const backendBaseUrl = normalizeBackendBaseUrl(settings.betaBackendUrl);
  await ensureBackendOriginPermission(backendBaseUrl);
  const deviceId = await getOrCreateDeviceId();
  const data = await postJson(`${backendBaseUrl}/beta/bootstrap`, {
    device_id: deviceId,
    extension_version: getExtensionVersion(),
  });
  return {
    ...data,
    backendBaseUrl,
    deviceId,
  };
}

async function refreshBetaQuota(settings) {
  if (!isHostedBetaMode(settings)) {
    clearBetaQuotaUi();
    return null;
  }
  try {
    const snapshot = await fetchBetaBootstrap(settings);
    renderBetaQuotaState(snapshot);
    return snapshot;
  } catch (error) {
    clearBetaQuotaUi();
    renderBetaStatusMessage(error instanceof Error ? error.message : "Beta quota 检查失败。", { tone: "error" });
    return null;
  }
}

async function callHostedBetaEpubFromTranscript({ settings, title, sourceTitle, language, transcriptText, sourceContext, metadata }) {
  const backendBaseUrl = normalizeBackendBaseUrl(settings.betaBackendUrl);
  await ensureBackendOriginPermission(backendBaseUrl, { interactive: true });
  const deviceId = await getOrCreateDeviceId();
  return postJson(`${backendBaseUrl}/beta/epub/from-transcript`, {
    device_id: deviceId,
    extension_version: getExtensionVersion(),
    title,
    source_title: sourceTitle,
    language,
    transcript_text: transcriptText,
    source_context: sourceContext
      ? {
          source_type: sourceContext.sourceType,
          canonical_episode_url: sourceContext.canonicalEpisodeUrl || undefined,
          trusted_title: sourceContext.trustedTitle,
          shownotes_text: sourceContext.shownotesText || undefined,
        }
      : undefined,
    metadata,
    compliance_declaration: {
      for_personal_or_authorized_use_only: true,
      no_commercial_use: true,
    },
  });
}

function updateSettingsModeUi(modeInput) {
  const policy = resolveLaunchModePolicy(modeInput, {
    hostedBetaEnabled,
  });
  const isHosted = policy.effectiveMode === "hosted_beta";
  elements.betaBackendUrlRow.hidden = !isHosted;
  elements.llmBaseUrlRow.hidden = true;
  elements.llmModelRow.hidden = isHosted;
  elements.llmApiKeyRow.hidden = isHosted;
  elements.llmAdvancedSettings.hidden = true;
  elements.settingsModeHint.textContent = getSettingsModeHint(modeInput, {
    hostedBetaEnabled,
  });
  if (!isHosted) {
    clearBetaQuotaUi();
  } else if (elements.betaQuotaBadge) {
    elements.betaQuotaBadge.hidden = false;
    elements.betaQuotaBadge.textContent = "剩余免费转录点数 --";
  }
}

function collectValidatedSettings({ requireApiKey = false } = {}) {
  const launchMode = assertLaunchModeAvailable(elements.launchMode.value, {
    hostedBetaEnabled,
  });
  const betaBackendUrl = String(elements.betaBackendUrl.value || defaultBetaBackendUrl || DEFAULT_BETA_BACKEND_URL).trim();
  if (launchMode === "hosted_beta") {
    return {
      launchMode,
      betaBackendUrl: normalizeBackendBaseUrl(betaBackendUrl),
      llmBaseUrl: DEFAULT_LLM_SETTINGS.llmBaseUrl,
      llmApiKey: "",
      llmModel: DEFAULT_LLM_SETTINGS.llmModel,
      temperature: undefined,
      reasoningEffort: normalizeReasoningEffort(DEFAULT_LLM_SETTINGS.reasoningEffort),
    };
  }

  const llmBaseUrl = normalizeLlmBaseUrl(elements.llmBaseUrl.value || DEFAULT_LLM_SETTINGS.llmBaseUrl);
  const llmApiKey = String(elements.llmApiKey.value || "").trim();
  if (requireApiKey && !llmApiKey) {
    throw new Error("请先在模型设置里填写 API key。");
  }
  const llmModel = String(elements.llmModel.value || DEFAULT_LLM_SETTINGS.llmModel).trim();
  if (!llmModel) {
    throw new Error("请先在模型设置里填写模型名称。");
  }
  const temperatureInput = elements.llmTemperature.value;
  const temperature = temperatureInput === "" ? undefined : Number(temperatureInput);
  if (temperature !== undefined && !Number.isFinite(temperature)) {
    throw new Error("温度设置必须是数字。");
  }
  return {
    launchMode,
    betaBackendUrl,
    llmBaseUrl,
    llmApiKey,
    llmModel,
    temperature,
    reasoningEffort: normalizeReasoningEffort(elements.llmReasoningEffort.value),
  };
}

function buildGenerationTitle() {
  const userTitle = "";
  const generatedTitle = getBaseGeneratedTitle();
  return {
    userTitle,
    generatedTitle,
    titleHint: userTitle || generatedTitle,
    sourceTitleHint: generatedTitle || userTitle,
  };
}

function getCurrentSourceFingerprint() {
  return buildSourceFingerprint({
    transcriptText: elements.transcriptText.value,
    episodeUrl: elements.episodeUrl.value,
    sourceImport: getCurrentSourceImport(),
  });
}

function resetDerivedPipelineState({ progressStage = "-", progressStatus = getInterfaceCopy().idleStatus, progressValue = 0 } = {}) {
  revokeArtifactUrls();
  runtimeState.reset();
  derivedModelTitle = "";
  renderNormalizedTranscript(null);
  renderWorkingNotes(null);
  renderBookletDraft(null);
  elements.epubContainer.innerHTML = "";
  setStepState("notes", "", "等待中");
  setStepState("draft", "", "等待中");
  setStepState("epub", "", "等待中");
  updateProgress(progressStatus, progressStage, progressValue);
  renderResolvedTitlePreview();
}

function invalidateDerivedPipelineState(reason = "源 transcript 已修改，需重新生成") {
  const hasDerivedState = runtimeState.hasDerivedState();
  if (!hasDerivedState) {
    derivedModelTitle = "";
    runtimeState.clearDerivedSourceFingerprint();
    renderResolvedTitlePreview();
    return false;
  }
  clearError();
  resetDerivedPipelineState({ progressStage: reason, progressStatus: getInterfaceCopy().idleStatus, progressValue: 0 });
  return true;
}

function invalidateDerivedStateIfSourceChanged() {
  if (
    !isDerivedStateStale({
      currentSourceFingerprint: getCurrentSourceFingerprint(),
      derivedSourceFingerprint: runtimeState.getDerivedSourceFingerprint(),
    })
  ) {
    return false;
  }
  return invalidateDerivedPipelineState();
}

function preparePipelineRun(startStage) {
  clearError();
  revokeArtifactUrls();

  if (startStage === "notes") {
    resetDerivedPipelineState({ progressStage: "-", progressStatus: getInterfaceCopy().idleStatus, progressValue: 0 });
    return;
  }

  if (startStage === "draft") {
    runtimeState.clearDraftAndEpubOutputs();
    elements.epubContainer.innerHTML = "";
    applyPipelineTransitionPlan(derivePipelineTransitionPlan({ phase: "prepare_draft" }));
    return;
  }

  if (startStage === "epub") {
    runtimeState.clearEpubOutputs();
    elements.epubContainer.innerHTML = "";
    applyPipelineTransitionPlan(derivePipelineTransitionPlan({ phase: "prepare_epub" }));
  }
}

function renderArtifactSummaryCard(summary, message) {
  elements.epubContainer.innerHTML = "";
  if (!summary) {
    return;
  }
  const card = document.createElement("div");
  card.className = "artifact-summary-card";

  const title = document.createElement("div");
  title.className = "artifact-summary-title";
  title.textContent = summary.file_name || "EPUB";
  card.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "artifact-summary-meta";
  const sizeText = summary.size_bytes ? `${(summary.size_bytes / 1024).toFixed(1)} KB` : "未知大小";
  meta.textContent = message || `${sizeText} · ${summary.created_at ? new Date(summary.created_at).toLocaleString() : "已生成"}`;
  card.appendChild(meta);

  elements.epubContainer.appendChild(card);
}

function renderArtifacts(data) {
  revokeArtifactUrls();
  elements.epubContainer.innerHTML = "";
  const items = Array.isArray(data?.artifacts) ? data.artifacts : [];
  if (!items.length) return;

  for (const item of items) {
    const downloadUrl = typeof item.download_url === "string" ? item.download_url : "";
    if (downloadUrl.startsWith("blob:") || downloadUrl.startsWith("http://") || downloadUrl.startsWith("https://")) {
      if (downloadUrl.startsWith("blob:")) {
        generatedArtifactUrls.push(downloadUrl);
      }
      const a = document.createElement("a");
      a.className = "artifact-card-link";
      a.href = downloadUrl;
      a.download = item.file_name;
      a.target = "_blank";
      a.rel = "noreferrer";
      a.innerHTML = `
        <div class="artifact-type">EPUB 已生成</div>
        <div>${item.file_name}</div>
      `;
      elements.epubContainer.appendChild(a);
      continue;
    }

    renderArtifactSummaryCard(normalizeArtifactSummary(item), "已导出，重新生成后会得到新的下载链接");
  }
}

function getPipelineRecoveryActions(failedStep) {
  const actions = [
    {
      label: "重新从头生成",
      stage: "notes",
      hidden: false,
    },
  ];

  if ((failedStep === "draft" || failedStep === "epub") && runtimeState.getWorkingNotes()) {
    actions.push({
      label: "从 Draft 继续",
      stage: "draft",
      hidden: false,
    });
  }

  if (failedStep === "epub" && runtimeState.getBookletDraft()) {
    actions.push({
      label: "重新导出 EPUB",
      stage: "epub",
      hidden: false,
    });
  }

  return actions;
}

function renderRecoveryActions(failedStep) {
  if (!elements.errorActions) {
    return;
  }
  elements.errorActions.innerHTML = "";
  const actions = getPipelineRecoveryActions(failedStep);
  for (const action of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "ghost small";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      if (isPipelineRunning) return;
      startPipeline(action.stage);
    });
    elements.errorActions.appendChild(button);
  }
}

function getPreflightErrorActions(message) {
  const text = String(message || "");
  if (/API key|模型|Base URL|官方接口|Beta Backend|backend|额度/.test(text)) {
    return [
      {
        label: "打开模型设置",
        onClick: () => openModal("modal-settings"),
      },
    ];
  }
  return [];
}

function getSourcePermissionLabel(sourceUrl) {
  if (inferSourceTypeFromUrl(sourceUrl) === "xiaoyuzhou_episode") {
    return "小宇宙链接";
  }
  return "小宇宙链接";
}

async function importSourceFromCurrentUrl({ interactive = true } = {}) {
  const sourceUrl = String(elements.episodeUrl.value || "").trim();
  if (!sourceUrl) {
    clearCurrentSourceImport();
    return null;
  }

  const normalizedSourceUrl = normalizeSupportedSourceUrl(sourceUrl);
  const loadingState = buildSourceImportFeedbackState({
    phase: "loading",
    interfaceLanguage: currentInterfaceLanguage,
  });
  renderSourceImportFeedback(loadingState.message, loadingState.tone);
  await ensureUrlOriginPermission(normalizedSourceUrl, {
    interactive,
    label: getSourcePermissionLabel(normalizedSourceUrl),
  });
  const imported = await importSourceFromUrl(normalizedSourceUrl);
  elements.episodeUrl.value = imported.canonicalEpisodeUrl || imported.sourceUrl || normalizedSourceUrl;
  lastAutoImportedSourceUrl = elements.episodeUrl.value.trim();
  setCurrentSourceImport(imported);
  if (imported?.transcriptText) {
    elements.transcriptText.value = imported.transcriptText;
    lastContentLanguage = inferTranscriptContentLanguage(imported.transcriptText, lastContentLanguage);
    const transcriptState = buildTranscriptFeedbackState({
      phase: "ready",
      entryMode: DEFAULT_ENTRY_MODE,
      interfaceLanguage: currentInterfaceLanguage,
    });
    renderTranscriptFeedback(transcriptState.message, transcriptState.tone);
    if (getEntryMode() !== DEFAULT_ENTRY_MODE) {
      setEntryMode(DEFAULT_ENTRY_MODE);
    }
  }
  const successState = buildSourceImportFeedbackState({
    phase: "success",
    sourceImport: imported,
    interfaceLanguage: currentInterfaceLanguage,
  });
  renderSourceImportFeedback(successState.message, successState.tone);
  return imported;
}

function scheduleAutoSourceImport() {
  if (autoImportTimer) {
    clearTimeout(autoImportTimer);
    autoImportTimer = null;
  }
  const sourceUrl = String(elements.episodeUrl.value || "").trim();
  if (!sourceUrl) {
    clearAutoImportState();
    return;
  }
  if (!isImportableSourceUrl(sourceUrl)) {
    return;
  }
  let normalizedSourceUrl = "";
  try {
    normalizedSourceUrl = normalizeSupportedSourceUrl(sourceUrl);
  } catch (_error) {
    return;
  }
  if (
    isSourceImportUsableForUrl(getCurrentSourceImport(), normalizedSourceUrl) ||
    lastAutoImportedSourceUrl === normalizedSourceUrl
  ) {
    return;
  }
  autoImportTimer = setTimeout(async () => {
    autoImportTimer = null;
    setImportSourceButtonState("loading");
    try {
      await importSourceFromCurrentUrl({ interactive: false });
      await persistWorkspace();
    } catch (error) {
      lastAutoImportedSourceUrl = "";
      setImportSourceButtonState("idle");
      if (isMissingOriginPermissionError(error)) {
        renderSourceImportFeedback("", "muted");
        clearError();
        return;
      }
      const errorState = buildSourceImportFeedbackState({
        phase: "error",
        errorMessage: error instanceof Error ? error.message : "导入来源失败。",
        interfaceLanguage: currentInterfaceLanguage,
      });
      renderSourceImportFeedback(errorState.message, errorState.tone);
      renderError(error instanceof Error ? error.message : (currentInterfaceLanguage === "en" ? "Source import failed." : "导入来源失败。"), { surface: "input" });
    }
  }, 250);
}

// -----------------------------------------------------------------------------
// UI Renderers
// -----------------------------------------------------------------------------

function updateProgress(status, stage, percentage) {
  if (elements.jobStatus) elements.jobStatus.textContent = status;
  if (elements.jobStage) elements.jobStage.textContent = stage;
  if (elements.jobProgress) elements.jobProgress.textContent = `${percentage}%`;
  if (elements.meterFill) elements.meterFill.style.width = `${Math.min(100, Math.max(0, percentage))}%`;
}

function applyPipelineTransitionPlan(plan) {
  if (!plan) {
    return;
  }
  for (const [stepKey, step] of Object.entries(plan.steps || {})) {
    if (!step) {
      continue;
    }
    setStepState(stepKey, step.state, step.statusText, { canView: step.canView });
  }
  if (plan.progress) {
    updateProgress(plan.progress.status, plan.progress.stage, plan.progress.percentage);
  }
}

function readCurrentPipelineRuntimeState() {
  return runtimeState.read();
}

function applyPipelineRuntimeState(nextState = {}) {
  runtimeState.apply(nextState);
}

async function finalizePipelineSuccess({
  mode = "local",
  epubResponse,
  downloadUrl = "",
  transitionPhase = "epub_completed",
  quotaSnapshot = null,
} = {}) {
  const preCompletionState = readCurrentPipelineRuntimeState();
  const completionState = derivePipelineCompletionState({
    mode,
    existingState: preCompletionState,
    epubResponse,
    currentSourceFingerprint: getCurrentSourceFingerprint(),
    downloadUrl,
  });
  const debugCaptureState = deriveDebugCaptureState({
    mode,
    existingState: preCompletionState,
    completionState,
  });
  renderArtifacts(epubResponse);
  await persistDebugBundle(debugCaptureState);
  applyPipelineRuntimeState(completionState);

  if (quotaSnapshot) {
    renderBetaQuotaState(quotaSnapshot);
  }

  applyPipelineTransitionPlan(derivePipelineTransitionPlan({ phase: transitionPhase }));
  await persistWorkspace();
  await saveToHistory();
  await clearPersistedWorkspaceDraft();
  await getStorageArea().remove([ENTRY_MODE_KEY, ENTRY_MODE_UPDATED_AT_KEY]);
}

async function finalizePipelineFailure({
  error,
  failedStep,
  settings,
} = {}) {
  const failureState = derivePipelineFailureState({
    existingState: readCurrentPipelineRuntimeState(),
  });
  applyPipelineRuntimeState(failureState);

  if (error?.code === "DAILY_LIMIT_REACHED" && isHostedBetaMode(settings)) {
    await refreshBetaQuota(settings);
  }

  renderPipelineError(error, failedStep);
  applyPipelineTransitionPlan(derivePipelineTransitionPlan({ phase: "pipeline_failed", failedStep }));
  if (failureState.shouldPersistWorkspace) {
    await persistWorkspace();
  }
}

function setStepState(stepKey, state, statusText, options = {}) {
  const stepEl = elements.steps[stepKey];
  if (!stepEl) return;
  const ui = derivePipelineStepUiState({
    stepKey,
    state,
    statusText,
    canView: options.canView,
    hasProcessStages: Boolean(runtimeState.getStepStages()[stepKey]?.length),
  });

  stepEl.classList.remove("active", "completed", "error");
  if (ui.state) stepEl.classList.add(ui.state);

  const statusEl = stepEl.querySelector(".step-status");
  const viewBtnMap = { notes: "viewNotes", draft: "viewDraft" };
  const viewBtnKey = viewBtnMap[stepKey];
  const processBtn = elements.processBtns[stepKey];

  if (ui.statusMode === "spinner") {
    statusEl.innerHTML = `<span class="spinner"></span>${ui.statusText}`;
  } else {
    statusEl.textContent = ui.statusText;
  }

  if (viewBtnKey) {
    const viewBtn = elements.btns[viewBtnKey];
    if (viewBtn) {
      viewBtn.hidden = true;
    }
  }
  if (processBtn) {
    processBtn.hidden = true;
  }
}

// ----------------------------------------------------------------------------- 
// Process View (per-step structured cards)
// -----------------------------------------------------------------------------

function renderProcessView(stepKey) {
  const stages = runtimeState.getStepStages()[stepKey] || [];
  elements.processModalTitle.textContent = STEP_TITLES[stepKey] || "生成过程";
  elements.processContent.innerHTML = "";

  if (!stages.length) {
    elements.processContent.innerHTML = '<div class="empty-state">暂无过程数据</div>';
    return;
  }

  const rawStage = stages.find(s => s.stage === "transcript");
  const inputStage = stages.find(s => s.stage === "normalization") || rawStage;
  const requestStage = stages.find(s => s.stage === "llm_request");
  const responseStage = stages.find(s => s.stage === "llm_response");
  const epubStage = stages.find(s => s.stage === "epub");

  // Duration card
  if (stages.length >= 2) {
    const first = new Date(stages[0].ts);
    const last = new Date(stages[stages.length - 1].ts);
    const durationSec = ((last - first) / 1000).toFixed(1);
    elements.processContent.appendChild(buildProcessCard("耗时", [
      ["用时", `${durationSec} 秒`],
      ["开始", new Date(stages[0].ts).toLocaleTimeString()],
    ]));
  }

  // Input summary card
  if (inputStage?.input) {
    const inp = inputStage.input;
    const fields = [];
    if (inp.transcript_chars) fields.push(["逐字稿长度", `${inp.transcript_chars.toLocaleString()} 字符`]);
    if (inp.raw_transcript_chars) fields.push(["原始文本长度", `${inp.raw_transcript_chars.toLocaleString()} 字符`]);
    if (inp.source_type) fields.push(["输入类型", inp.source_type]);
    if (inp.normalized_mode) fields.push(["标准化模式", inp.normalized_mode]);
    if (inp.segment_count != null) fields.push(["标准化分段数", String(inp.segment_count)]);
    if (inp.named_speaker_count != null) fields.push(["识别到的说话人", String(inp.named_speaker_count)]);
    if (inp.timestamped_segment_count != null) fields.push(["带时间点的分段", String(inp.timestamped_segment_count)]);
    if (inp.section_count != null) fields.push(["章节数", String(inp.section_count)]);
    if (inp.summary_count != null) fields.push(["摘要条数", String(inp.summary_count)]);
    if (inp.notes_section_count != null) fields.push(["笔记章节数", String(inp.notes_section_count)]);
    if (fields.length) elements.processContent.appendChild(buildProcessCard("输入概况", fields));
  }

  // Model config card
  if (requestStage?.config || inputStage?.config) {
    const cfg = requestStage?.config || inputStage?.config;
    const fields = [];
    if (cfg.model) fields.push(["模型", cfg.model]);
    if (cfg.temperature != null) fields.push(["温度", String(cfg.temperature)]);
    if (cfg.response_format) fields.push(["输出格式", cfg.response_format]);
    if (cfg.reasoning?.effort) fields.push(["推理强度", cfg.reasoning.effort]);
    if (cfg.endpoint) fields.push(["接口", cfg.endpoint.replace(/^https?:\/\//, "")]);
    if (cfg.flow) fields.push(["流程", cfg.flow]);
    if (fields.length) elements.processContent.appendChild(buildProcessCard("模型配置", fields));
  }

  // Result card
  if (responseStage?.output) {
    const out = responseStage.output;
    const fields = [];
    if (out.http_status != null) fields.push(["HTTP 状态", String(out.http_status), out.http_status === 200 ? "success" : "error"]);
    if (out.parse_ok != null) fields.push(["解析结果", out.parse_ok ? "成功" : "失败", out.parse_ok ? "success" : "error"]);
    if (fields.length) elements.processContent.appendChild(buildProcessCard("处理结果", fields));
  }

  // EPUB-specific result
  if (epubStage?.output) {
    const out = epubStage.output;
    const fields = [];
    if (out.file_name) fields.push(["文件名", out.file_name]);
    if (out.size_bytes) fields.push(["文件大小", `${(out.size_bytes / 1024).toFixed(1)} KB`]);
    if (out.checksum_sha256) fields.push(["校验值", out.checksum_sha256.slice(0, 16) + "..."]);
    if (fields.length) elements.processContent.appendChild(buildProcessCard("导出结果", fields));
  }

  // Prompt text (collapsible, full content)
  if (requestStage?.input?.prompt_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("发送给模型的提示词", requestStage.input.prompt_preview)
    );
  }

  // Response text (collapsible, full content)
  if (responseStage?.output?.raw_content_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("模型返回的内容", responseStage.output.raw_content_preview)
    );
  }

  // Input previews
  if (rawStage?.input?.transcript_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("输入的逐字稿（预览）", rawStage.input.transcript_preview)
    );
  }
  if (inputStage?.input?.normalized_transcript_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("整理后的逐字稿", inputStage.input.normalized_transcript_preview)
    );
  }
  if (inputStage?.input?.normalized_segments_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("整理后的片段", inputStage.input.normalized_segments_preview)
    );
  }
  if (inputStage?.input?.working_notes_preview) {
    elements.processContent.appendChild(
      buildCollapsibleText("输入的内容要点", inputStage.input.working_notes_preview)
    );
  }
}

function buildProcessCard(label, fields) {
  const card = document.createElement("div");
  card.className = "process-card";
  const labelEl = document.createElement("div");
  labelEl.className = "process-card-label";
  labelEl.textContent = label;
  card.appendChild(labelEl);
  for (const [key, value, cls] of fields) {
    const row = document.createElement("div");
    row.className = "process-field";
    const k = document.createElement("span");
    k.className = "process-field-key";
    k.textContent = key;
    const v = document.createElement("span");
    v.className = "process-field-value" + (cls ? ` ${cls}` : "");
    v.textContent = value;
    row.appendChild(k);
    row.appendChild(v);
    card.appendChild(row);
  }
  return card;
}

function buildCollapsibleText(label, text) {
  const block = document.createElement("div");
  block.className = "process-text-block";
  const labelEl = document.createElement("div");
  labelEl.className = "process-text-label";
  labelEl.textContent = label;
  const body = document.createElement("div");
  body.className = "process-text-body";
  body.textContent = text;
  labelEl.addEventListener("click", () => {
    labelEl.classList.toggle("open");
    body.classList.toggle("open");
  });
  block.appendChild(labelEl);
  block.appendChild(body);
  return block;
}

function renderNormalizedTranscript(normalizedTranscript) {
  runtimeState.setNormalizedTranscript(normalizedTranscript);
  elements.normalizedTranscriptStats.innerHTML = "";
  elements.normalizedTranscriptPreview.innerHTML = "";
  elements.normalizedTranscriptSegments.innerHTML = "";

  if (!normalizedTranscript?.plainText || !normalizedTranscript?.segments?.length) {
    elements.normalizedTranscriptEmpty.hidden = false;
    elements.normalizedTranscriptPanel.hidden = true;
    return;
  }

  const stats = [
    ["标准化模式", normalizedTranscript.mode || "-"],
    ["原始文本长度", `${normalizedTranscript.stats?.raw_chars?.toLocaleString?.() || 0} 字符`],
    ["标准化后长度", `${normalizedTranscript.stats?.normalized_chars?.toLocaleString?.() || 0} 字符`],
    ["分段数", String(normalizedTranscript.stats?.segment_count || 0)],
    ["识别到的说话人", String(normalizedTranscript.stats?.named_speaker_count || 0)],
    ["带时间点的分段", String(normalizedTranscript.stats?.timestamped_segment_count || 0)],
  ];
  for (const [label, value] of stats) {
    const row = document.createElement("div");
    row.className = "normalized-transcript-stat";
    const k = document.createElement("strong");
    k.textContent = label;
    const v = document.createElement("span");
    v.textContent = value;
    row.appendChild(k);
    row.appendChild(v);
    elements.normalizedTranscriptStats.appendChild(row);
  }
  elements.normalizedTranscriptStats.className = "normalized-transcript-stats";

  const preview = document.createElement("pre");
  preview.className = "normalized-transcript-block";
  preview.textContent = normalizedTranscript.plainText;
  elements.normalizedTranscriptPreview.appendChild(preview);

  for (const segment of normalizedTranscript.segments) {
    const block = document.createElement("pre");
    block.className = "normalized-transcript-block";
    const header = [segment.index ? `#${segment.index}` : "", segment.speaker || "", segment.timestamp || ""].filter(Boolean).join(" · ");
    block.textContent = header ? `${header}\n${segment.text}` : segment.text;
    elements.normalizedTranscriptSegments.appendChild(block);
  }

  elements.normalizedTranscriptEmpty.hidden = true;
  elements.normalizedTranscriptPanel.hidden = false;
}

function renderWorkingNotes(notes) {
  const normalizedNotes = normalizeWorkingNotes(notes, notes?.title || getResolvedDisplayTitle());
  runtimeState.setWorkingNotes(normalizedNotes);
  elements.workingNotesSummary.innerHTML = "";
  elements.workingNotesSections.innerHTML = "";
  if (!normalizedNotes?.summary?.length || !normalizedNotes?.sections?.length) {
    elements.workingNotesEmpty.hidden = false;
    elements.workingNotesPanel.hidden = true;
    return;
  }
  for (const item of normalizedNotes.summary) {
    const li = document.createElement("li");
    li.textContent = item;
    elements.workingNotesSummary.appendChild(li);
  }
  for (const section of normalizedNotes.sections) {
    const article = document.createElement("article");
    article.className = "working-note-section";
    const title = document.createElement("h4");
    title.textContent = section.heading;
    article.appendChild(title);
    if (section.gist) {
      const gist = document.createElement("p");
      gist.className = "working-note-gist";
      gist.textContent = section.gist;
      article.appendChild(gist);
    }

    if (section.claims?.length || section.evidence?.length) {
      article.appendChild(buildWorkingNoteArgumentBlock(section));
    }

    if (section.dialogue?.length) {
      const dialogueLabel = document.createElement("div");
      dialogueLabel.className = "working-note-subtitle";
      dialogueLabel.textContent = "关键对话";
      article.appendChild(dialogueLabel);

      const dialogue = document.createElement("div");
      dialogue.className = "working-note-excerpts";
      for (const item of section.dialogue || []) {
        const block = document.createElement("blockquote");
        block.className = "working-note-excerpt working-note-dialogue";
        block.textContent = item.speaker ? `${item.speaker}：${item.text}` : item.text;
        dialogue.appendChild(block);
      }
      article.appendChild(dialogue);
    }

    if (section.sparks?.length) {
      const sparksLabel = document.createElement("div");
      sparksLabel.className = "working-note-subtitle";
      sparksLabel.textContent = "对话火花";
      article.appendChild(sparksLabel);

      const sparks = document.createElement("div");
      sparks.className = "working-note-excerpts";
      for (const item of section.sparks || []) {
        const block = document.createElement("blockquote");
        block.className = "working-note-excerpt working-note-spark";
        block.textContent = item.speaker ? `${item.speaker}：${item.text}` : item.text;
        sparks.appendChild(block);
      }
      article.appendChild(sparks);
    }

    elements.workingNotesSections.appendChild(article);
  }
  elements.workingNotesEmpty.hidden = true;
  elements.workingNotesPanel.hidden = false;
}

function buildWorkingNoteArgumentBlock(section) {
  const wrapper = document.createElement("div");

  const label = document.createElement("div");
  label.className = "working-note-subtitle";
  label.textContent = "主要观点与论据";
  wrapper.appendChild(label);

  const card = document.createElement("div");
  card.className = "working-note-argument-group";

  if (section.claims?.length) {
    const claimsLabel = document.createElement("div");
    claimsLabel.className = "working-note-argument-subtitle";
    claimsLabel.textContent = "主要观点";
    card.appendChild(claimsLabel);

    const claims = document.createElement("ul");
    for (const claim of section.claims || []) {
      const li = document.createElement("li");
      li.textContent = claim;
      claims.appendChild(li);
    }
    card.appendChild(claims);
  }

  if (section.evidence?.length) {
    const evidenceLabel = document.createElement("div");
    evidenceLabel.className = "working-note-argument-subtitle";
    evidenceLabel.textContent = "为什么这么说";
    card.appendChild(evidenceLabel);

    const evidence = document.createElement("ul");
    evidence.className = "working-note-argument-list";
    for (const item of section.evidence || []) {
      const li = document.createElement("li");
      if (item.speaker) {
        const speaker = document.createElement("strong");
        speaker.className = "working-note-evidence-speaker";
        speaker.textContent = `${item.speaker}：`;
        li.appendChild(speaker);
      }
      li.appendChild(document.createTextNode(item.text || ""));
      evidence.appendChild(li);
    }
    card.appendChild(evidence);
  }

  wrapper.appendChild(card);
  return wrapper;
}

function renderBookletDraft(draft) {
  runtimeState.setBookletDraft(draft);
  elements.bookletDraftSections.innerHTML = "";
  if (!draft?.sections?.length) {
    elements.bookletDraftTitle.textContent = "";
    elements.bookletDraftEmpty.hidden = false;
    elements.bookletDraftPanel.hidden = true;
    return;
  }
  elements.bookletDraftTitle.textContent = draft.title || "未命名 Draft";
  for (const section of draft.sections) {
    const article = document.createElement("article");
    article.className = "draft-section";
    const heading = document.createElement("h4");
    heading.textContent = section.heading;
    article.appendChild(heading);

    if (section.intro) {
      const introLabel = document.createElement("div");
      introLabel.className = "draft-section-label";
      introLabel.textContent = "这一部分在讲什么";
      article.appendChild(introLabel);

      const intro = document.createElement("p");
      intro.className = "draft-section-intro";
      intro.textContent = section.intro;
      article.appendChild(intro);
    }

    if (section.conceptNote) {
      const conceptLabel = document.createElement("div");
      conceptLabel.className = "draft-section-label";
      conceptLabel.textContent = "关键概念补充";
      article.appendChild(conceptLabel);

      const concept = document.createElement("p");
      concept.className = "draft-section-note";
      concept.textContent = section.conceptNote;
      article.appendChild(concept);
    }

    if (section.claims?.length || section.why?.length || section.butAlso?.length || section.evidence?.length) {
      article.appendChild(buildDraftArgumentBlock(section));
    }

    if (section.quotes?.length) {
      article.appendChild(buildDraftSpeakerTextBlock("原话摘录", section.quotes, "draft-quote"));
    }

    if (section.dialogue?.length) {
      article.appendChild(buildDraftSpeakerTextBlock("关键对话", section.dialogue, "draft-dialogue"));
    }

    if (!section.intro && !section.conceptNote && !section.claims?.length && !section.why?.length && !section.butAlso?.length && !section.evidence?.length && !section.quotes?.length && !section.dialogue?.length) {
      const paragraphs = String(section.body || "")
        .split(/\n{2,}/).map(item => item.replace(/\s+/g, " ").trim()).filter(Boolean);
      for (const paragraph of paragraphs) {
        const p = document.createElement("p");
        p.textContent = paragraph;
        article.appendChild(p);
      }
    }
    elements.bookletDraftSections.appendChild(article);
  }
  elements.bookletDraftEmpty.hidden = true;
  elements.bookletDraftPanel.hidden = false;
}

function buildDraftSpeakerTextBlock(labelText, entries, toneClass) {
  const wrapper = document.createElement("div");

  const label = document.createElement("div");
  label.className = "draft-section-label";
  label.textContent = labelText;
  wrapper.appendChild(label);

  const list = document.createElement("div");
  list.className = "draft-entries";
  for (const entry of entries) {
    const block = document.createElement("blockquote");
    block.className = `draft-entry ${toneClass}`;
    const rawText = typeof entry === "string" ? entry : (entry.speaker ? `${entry.speaker}：${entry.text}` : entry.text);
    block.textContent = String(rawText || "").replace(/\s+((?:[A-Za-z][A-Za-z0-9_-]{0,15}|[\u4e00-\u9fa5·]{1,12})[：:])/g, "\n$1");
    list.appendChild(block);
  }
  wrapper.appendChild(list);
  return wrapper;
}

function buildDraftArgumentBlock(section) {
  const wrapper = document.createElement("div");

  const label = document.createElement("div");
  label.className = "draft-section-label";
  label.textContent = "主要观点与论据";
  wrapper.appendChild(label);

  const card = document.createElement("div");
  card.className = "draft-argument-group";

  if (section.claims?.length) {
    const claimsLabel = document.createElement("div");
    claimsLabel.className = "draft-argument-subtitle";
    claimsLabel.textContent = "主要观点";
    card.appendChild(claimsLabel);

    const claims = document.createElement("ul");
    claims.className = "draft-section-list draft-argument-list";
    for (const claim of section.claims) {
      const li = document.createElement("li");
      li.textContent = claim;
      claims.appendChild(li);
    }
    card.appendChild(claims);
  }

  if (section.why?.length) {
    const whyLabel = document.createElement("div");
    whyLabel.className = "draft-argument-subtitle";
    whyLabel.textContent = "为什么这么说";
    card.appendChild(whyLabel);

    const why = document.createElement("ul");
    why.className = "draft-section-list draft-argument-list draft-why-list";
    for (const item of section.why) {
      const li = document.createElement("li");
      li.textContent = item;
      why.appendChild(li);
    }
    card.appendChild(why);
  }

  if (section.butAlso?.length) {
    const butAlsoLabel = document.createElement("div");
    butAlsoLabel.className = "draft-argument-subtitle";
    butAlsoLabel.textContent = "但也要看到";
    card.appendChild(butAlsoLabel);

    const butAlso = document.createElement("ul");
    butAlso.className = "draft-section-list draft-argument-list draft-but-also-list";
    for (const item of section.butAlso) {
      const li = document.createElement("li");
      li.textContent = item;
      butAlso.appendChild(li);
    }
    card.appendChild(butAlso);
  }

  if (section.evidence?.length) {
    const evidenceLabel = document.createElement("div");
    evidenceLabel.className = "draft-argument-subtitle";
    evidenceLabel.textContent = "主要论据与例子";
    card.appendChild(evidenceLabel);

    const evidence = document.createElement("ul");
    evidence.className = "draft-section-list draft-argument-list draft-evidence-list";
    for (const item of section.evidence) {
      const li = document.createElement("li");
      li.textContent = typeof item === "string" ? item : (item?.speaker ? `${item.speaker}：${item.text}` : item?.text || "");
      evidence.appendChild(li);
    }
    card.appendChild(evidence);
  }

  wrapper.appendChild(card);
  return wrapper;
}

// -----------------------------------------------------------------------------
// History
// -----------------------------------------------------------------------------

async function saveToHistory() {
  const title = getResolvedDisplayTitle();
  if (!title || (!runtimeState.getBookletDraft() && !runtimeState.getArtifactSummary())) return;

  const entry = buildHistoryEntry({
    ...buildWorkspaceSnapshot({
      title,
      titleOverride: elements.title.value.trim(),
      language: getCurrentContentLanguage(),
      episodeUrl: elements.episodeUrl.value,
      sourceImport: getCurrentSourceImport(),
      transcriptText: elements.transcriptText.value || "",
      normalizedTranscript: runtimeState.getNormalizedTranscript(),
      workingNotes: runtimeState.getWorkingNotes(),
      bookletDraft: runtimeState.getBookletDraft(),
      stepStages: runtimeState.getStepStages(),
      artifactSummary: persistableArtifactSummary(runtimeState.getArtifactSummary()),
      derivedSourceFingerprint: runtimeState.getDerivedSourceFingerprint() || null,
    }),
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    pinned: false,
    sectionCount: runtimeState.getBookletDraft()?.sections?.length || 0,
  });

  const stored = await getStorageArea().get([HISTORY_KEY]);
  const history = stored[HISTORY_KEY] || [];
  history.unshift(entry);

  // Cap at HISTORY_MAX_ENTRIES — drop oldest unpinned first
  while (history.length > HISTORY_MAX_ENTRIES) {
    const lastUnpinnedIdx = history.findLastIndex(e => !e.pinned);
    if (lastUnpinnedIdx === -1) break; // all pinned, can't trim further
    history.splice(lastUnpinnedIdx, 1);
  }

  await getStorageArea().set({ [HISTORY_KEY]: history });
}

async function renderHistoryList() {
  const stored = await getStorageArea().get([HISTORY_KEY]);
  const history = stored[HISTORY_KEY] || [];

  elements.historyList.innerHTML = "";
  if (!history.length) {
    elements.historyEmpty.hidden = false;
    return;
  }
  elements.historyEmpty.hidden = true;

  // Sort: pinned first, then by date desc
  const sorted = [...history].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return new Date(b.createdAt) - new Date(a.createdAt);
  });

  const pinned = sorted.filter(e => e.pinned);
  const unpinned = sorted.filter(e => !e.pinned);

  if (pinned.length) {
    const div = document.createElement("div");
    div.className = "history-divider";
    div.textContent = getInterfaceCopy().historyDividerPinned;
    elements.historyList.appendChild(div);
    for (const entry of pinned) elements.historyList.appendChild(buildHistoryCard(entry));
  }
  if (unpinned.length) {
    const div = document.createElement("div");
    div.className = "history-divider";
    div.textContent = pinned.length ? getInterfaceCopy().historyDividerAll : getInterfaceCopy().historyDividerHistory;
    elements.historyList.appendChild(div);
    for (const entry of unpinned) elements.historyList.appendChild(buildHistoryCard(entry));
  }
}

function buildHistoryCard(entry) {
  const card = document.createElement("div");
  card.className = `history-card${entry.pinned ? " pinned" : ""}`;

  const body = document.createElement("div");
  body.style.overflow = "hidden";
  body.addEventListener("click", () => loadFromHistory(entry));

  const title = document.createElement("div");
  title.className = "history-card-title";
  title.textContent = entry.title || "未命名 EPUB";
  body.appendChild(title);

  const meta = document.createElement("div");
  meta.className = "history-card-meta";
  const date = new Date(entry.createdAt);
  meta.textContent = `${date.toLocaleDateString()} · ${entry.sectionCount} 节`;
  body.appendChild(meta);

  const actions = document.createElement("div");
  actions.className = "history-card-actions";

  const pinBtn = document.createElement("button");
  pinBtn.textContent = entry.pinned ? "★" : "☆";
  pinBtn.title = entry.pinned ? "取消收藏" : "收藏";
  pinBtn.addEventListener("click", (e) => { e.stopPropagation(); toggleHistoryPin(entry.id); });

  const delBtn = document.createElement("button");
  delBtn.textContent = "🗑";
  delBtn.title = "删除";
  delBtn.addEventListener("click", (e) => { e.stopPropagation(); deleteHistoryEntry(entry.id); });

  actions.appendChild(pinBtn);
  actions.appendChild(delBtn);

  card.appendChild(body);
  card.appendChild(actions);
  return card;
}

async function toggleHistoryPin(id) {
  const stored = await getStorageArea().get([HISTORY_KEY]);
  const history = stored[HISTORY_KEY] || [];
  const entry = history.find(e => e.id === id);
  if (entry) entry.pinned = !entry.pinned;
  await getStorageArea().set({ [HISTORY_KEY]: history });
  await renderHistoryList();
}

async function deleteHistoryEntry(id) {
  if (!confirm("确定删除这条历史记录？")) return;
  const stored = await getStorageArea().get([HISTORY_KEY]);
  const history = (stored[HISTORY_KEY] || []).filter(e => e.id !== id);
  await getStorageArea().set({ [HISTORY_KEY]: history });
  await renderHistoryList();
}

function restoreSnapshotState(snapshotLike, { restoreArtifactSummaryMode = "ifPresent" } = {}) {
  const restored = applyRestoredSnapshot({
    snapshotLike,
    restoreArtifactSummaryMode,
    deriveRestoredWorkspaceState,
    setFormState: (form) => {
      setEntryMode(
        resolveRestoredEntryMode({
          entryMode: form.entryMode,
          sourceImport: form.sourceImport,
          transcriptText: form.transcriptText,
        }),
      );
      elements.title.value = form.titleOverride || "";
      lastContentLanguage = String(form.language || "zh-CN");
      elements.episodeUrl.value = form.episodeUrl;
      elements.transcriptText.value = form.transcriptText;
      derivedModelTitle = "";
      setCurrentSourceImport(form.sourceImport);
      clearSourceImportFeedback();
    },
    renderNormalizedTranscript,
    renderWorkingNotes,
    renderBookletDraft,
    runtimeState,
  });
  return restored;
}

function loadFromHistory(entry) {
  restoreHistoryEntryToWorkspace({
    entry,
    closeAllModals,
    clearError,
    resetDerivedPipelineState,
    applyRestoredSnapshot: (nextEntry, options) => restoreSnapshotState(nextEntry, options),
    switchView,
    applyRestoredPipelineUi,
    persistWorkspace,
  }).catch(console.error);
}

// -----------------------------------------------------------------------------
// Pipeline Orchestration
// -----------------------------------------------------------------------------
function resetPipelineUI() {
  preparePipelineRun("notes");
}

function getFailedStepKey() {
  for (const step of ["notes", "draft", "epub"]) {
    const el = elements.steps[step];
    if (el && !el.classList.contains("completed")) {
      return step;
    }
  }
  return "notes";
}

function renderPipelineError(error, failedStep) {
  const message = error instanceof Error ? error.message : "流水线执行失败";
  renderError(message);
  renderRecoveryActions(failedStep);
}

function applyRestoredPipelineUi(snapshotLike, { sourceKind = "workspace" } = {}) {
  const ui = deriveRestoredPipelineUi(snapshotLike, { sourceKind });
  if (!ui.showPipeline) {
    return;
  }

  switchView("pipeline");
  elements.epubContainer.innerHTML = "";

  setStepState("notes", ui.notes.state, ui.notes.statusText, { canView: ui.notes.canView });
  setStepState("draft", ui.draft.state, ui.draft.statusText, { canView: ui.draft.canView });
  setStepState("epub", ui.epub.state, ui.epub.statusText);

  if (runtimeState.getArtifactSummary() && ui.artifactMessage) {
    renderArtifactSummaryCard(runtimeState.getArtifactSummary(), ui.artifactMessage);
  }

  if (ui.progress) {
    updateProgress(ui.progress.status, ui.progress.stage, ui.progress.percentage);
  }
}

async function startPipeline(startStage = "notes", { skipSourceImport = false } = {}) {
  if (isPipelineRunning) return;
  isPipelineRunning = true;
  let activeSettings = null;

  try {
    const settings = collectValidatedSettings({ requireApiKey: !isHostedBetaMode({ launchMode: elements.launchMode.value }) });
    activeSettings = settings;

    const sourceUrl = String(elements.episodeUrl.value || "").trim();
    if (sourceUrl && !skipSourceImport && !isSourceImportUsableForUrl(getCurrentSourceImport(), sourceUrl)) {
      try {
        await importSourceFromCurrentUrl({ interactive: true });
      } catch (error) {
        const message = error instanceof Error ? error.message : (currentInterfaceLanguage === "en" ? "Source import failed." : "导入来源失败。");
        renderError(message, {
          surface: "input",
          actions: [
            {
              label: "重试导入",
              onClick: () => {
                if (!isPipelineRunning) {
                  importSourceFromCurrentUrl({ interactive: true })
                    .then(() => persistWorkspace())
                    .catch((nextError) => {
                      renderError(nextError instanceof Error ? nextError.message : (currentInterfaceLanguage === "en" ? "Source import failed." : "导入来源失败。"), { surface: "input" });
                    });
                }
              },
            },
            {
              label: "仅用逐字稿继续",
              onClick: () => {
                if (!isPipelineRunning) {
                  clearError();
                  renderSourceImportFeedback(
                    currentInterfaceLanguage === "en"
                      ? "This run will skip source import and continue with the transcript only."
                      : "这次会跳过来源导入，仅使用逐字稿继续生成。",
                  );
                  startPipeline(startStage, { skipSourceImport: true });
                }
              },
            },
          ],
        });
        return;
      }
    }

    const { userTitle, generatedTitle } = buildGenerationTitle();
    const sourceImport = getCurrentSourceImport();
    const sourceContext = buildSourceContextFromImport(sourceImport);
    const {
      transcriptText,
      currentTitle,
      titleHint,
      sourceTitleHint,
      language,
      episodeUrl,
    } = resolvePipelineStartRequest({
      startStage,
      transcriptText: elements.transcriptText.value,
      maxChars: LONG_MATERIAL_HARD_CAP_CHARS,
      hasWorkingNotes: Boolean(runtimeState.getWorkingNotes()),
      hasBookletDraft: Boolean(runtimeState.getBookletDraft()),
      hasFreshDerivedState: !isDerivedStateStale({
        currentSourceFingerprint: getCurrentSourceFingerprint(),
        derivedSourceFingerprint: runtimeState.getDerivedSourceFingerprint(),
      }),
      userTitle,
      generatedTitle,
      latestDraftTitle: runtimeState.getBookletDraft()?.title || "",
      latestWorkingNotesTitle: runtimeState.getWorkingNotes()?.title || "",
      language: getCurrentContentLanguage(),
      episodeUrl: elements.episodeUrl.value,
    });

    preparePipelineControllerRun({
      startStage,
      userTitle,
      currentTitle,
      preparePipelineRun,
      switchView,
      setTitle: (nextTitle) => {
        derivedModelTitle = sanitizeGeneratedTitle(nextTitle);
        renderResolvedTitlePreview();
      },
    });

    if (isHostedBetaMode(settings)) {
      await runHostedPipeline({
        settings,
        request: {
          currentTitle,
          titleHint,
          sourceTitleHint,
          language,
          transcriptText,
          episodeUrl,
          sourceImport,
          sourceContext,
        },
        applyTransitionPlan: applyPipelineTransitionPlan,
        derivePipelineTransitionPlan,
        callHostedBetaEpubFromTranscript,
        finalizePipelineSuccess,
      });
      return;
    }

    const localCallbacks = createLocalPipelineControllerCallbacks({
      renderNormalizedTranscript,
      renderWorkingNotes,
      renderBookletDraft,
      runtimeState,
      setTitle: (nextTitle) => {
        derivedModelTitle = sanitizeGeneratedTitle(nextTitle);
        renderResolvedTitlePreview();
      },
    });

    await runLocalPipeline({
      startStage,
      settings,
      request: {
        currentTitle,
        titleHint,
        sourceTitleHint,
        language,
        transcriptText,
        episodeUrl,
        sourceImport,
        sourceContext,
      },
      userTitle,
      getCurrentTitle: () => getResolvedDisplayTitle(),
      getCurrentSourceFingerprint,
      getLatestWorkingNotes: () => runtimeState.getWorkingNotes(),
      getLatestBookletDraft: () => runtimeState.getBookletDraft(),
      getLatestNormalizedTranscript: () => runtimeState.getNormalizedTranscript(),
      applyTransitionPlan: applyPipelineTransitionPlan,
      derivePipelineTransitionPlan,
      setStepState,
      createWorkingNotesFromTranscript,
      createBookletDraftFromWorkingNotes,
      createEpubFromBookletDraft,
      onNotesGenerated: localCallbacks.onNotesGenerated,
      onDraftGenerated: localCallbacks.onDraftGenerated,
      createObjectUrl: (blob) => URL.createObjectURL(blob),
      finalizePipelineSuccess,
    });

  } catch (error) {
    console.error(error);
    await handlePipelineControllerError({
      error,
      isInputViewActive: elements.viewInput.classList.contains("active-view"),
      renderInputError: renderError,
      getPreflightErrorActions,
      getFailedStepKey,
      finalizePipelineFailure,
      fallbackSettings:
        activeSettings || {
          launchMode: getLaunchMode(elements.launchMode.value),
          betaBackendUrl: elements.betaBackendUrl.value,
        },
    });
  } finally {
    isPipelineRunning = false;
  }
}

// -----------------------------------------------------------------------------
// Settings & Workspace Storage
// -----------------------------------------------------------------------------
function getStorageArea() {
  if (!globalThis.chrome?.storage?.local) throw new Error("此页面必须运行在 Chrome 扩展环境里。");
  return chrome.storage.local;
}

async function getSettings() {
  const stored = await getStorageArea().get([SETTINGS_KEY]);
  const saved = stored[SETTINGS_KEY] || {};
  return {
    ...DEFAULT_LLM_SETTINGS,
    ...saved,
    launchMode: getInitialLaunchMode(saved.launchMode, { hostedBetaEnabled }),
    betaBackendUrl: saved.betaBackendUrl || defaultBetaBackendUrl || DEFAULT_BETA_BACKEND_URL,
    reasoningEffort: normalizeReasoningEffort(saved.reasoningEffort),
    prompts: { ...DEFAULT_PROMPTS },
  };
}

async function clearLegacyPromptOverrides() {
  const stored = await getStorageArea().get([SETTINGS_KEY]);
  const saved = stored[SETTINGS_KEY];
  if (!saved || !saved.prompts) {
    return;
  }
  const { prompts: _legacyPrompts, ...nextSettings } = saved;
  await getStorageArea().set({ [SETTINGS_KEY]: nextSettings });
}

async function loadSettings() {
  const settings = await getSettings();
  const modePolicy = resolveLaunchModePolicy(settings.launchMode, {
    hostedBetaEnabled,
  });
  elements.launchMode.value = modePolicy.effectiveMode;
  elements.betaBackendUrl.value = settings.betaBackendUrl || defaultBetaBackendUrl || DEFAULT_BETA_BACKEND_URL;
  elements.llmBaseUrl.value = settings.llmBaseUrl || DEFAULT_LLM_SETTINGS.llmBaseUrl;
  elements.llmApiKey.value = settings.llmApiKey || DEFAULT_LLM_SETTINGS.llmApiKey || "";
  elements.llmModel.value = settings.llmModel || DEFAULT_LLM_SETTINGS.llmModel;
  if (settings.temperature !== undefined) {
    elements.llmTemperature.value = settings.temperature;
  }
  elements.llmReasoningEffort.value = normalizeReasoningEffort(settings.reasoningEffort);

  elements.prompts.wnSystem.value = settings.prompts.wnSystem;
  elements.prompts.wnUser.value = settings.prompts.wnUser;
  elements.prompts.draftSystem.value = settings.prompts.draftSystem;
  elements.prompts.draftUser.value = settings.prompts.draftUser;
  updateSettingsModeUi(modePolicy.effectiveMode);
  await refreshBetaQuota({
    ...settings,
    launchMode: modePolicy.effectiveMode,
  });
}

async function saveSettings() {
  const settings = collectValidatedSettings({ requireApiKey: false });
  if (isHostedBetaMode(settings)) {
    await ensureBackendOriginPermission(settings.betaBackendUrl, { interactive: true });
  }
  await getStorageArea().set({ [SETTINGS_KEY]: settings });
  return settings;
}

async function clearPersistedWorkspaceDraft() {
  if (workspaceSaveTimer) {
    clearTimeout(workspaceSaveTimer);
    workspaceSaveTimer = null;
  }
  await getStorageArea().remove([WORKSPACE_KEY]);
}

async function persistWorkspace() {
  const snapshot = buildWorkspaceSnapshot({
    entryMode: getEntryMode(),
    title: getResolvedDisplayTitle(),
    titleOverride: elements.title.value.trim(),
    language: getCurrentContentLanguage(),
    episodeUrl: elements.episodeUrl.value,
    sourceImport: getCurrentSourceImport(),
    transcriptText: elements.transcriptText.value,
    normalizedTranscript: runtimeState.getNormalizedTranscript(),
    workingNotes: runtimeState.getWorkingNotes(),
    bookletDraft: runtimeState.getBookletDraft(),
    stepStages: runtimeState.getStepStages(),
    artifactSummary: persistableArtifactSummary(runtimeState.getArtifactSummary()),
    derivedSourceFingerprint: runtimeState.getDerivedSourceFingerprint() || null,
    savedAt: new Date().toISOString(),
  });
  await getStorageArea().set({ [WORKSPACE_KEY]: snapshot });
}

function scheduleWorkspaceSave() {
  if (workspaceSaveTimer) clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = setTimeout(() => persistWorkspace().catch(console.error), 500);
}

function resetWorkspaceDraftInputs() {
  clearError();
  resetDerivedPipelineState({ progressStage: "-", progressStatus: getInterfaceCopy().idleStatus, progressValue: 0 });
  elements.title.value = "";
  lastContentLanguage = "zh-CN";
  elements.episodeUrl.value = "";
  elements.transcriptText.value = "";
  clearCurrentSourceImport();
  clearSourceImportFeedback();
  setImportSourceButtonState("idle");
  if (elements.sourceImportPanel) {
    elements.sourceImportPanel.open = false;
  }
  switchView("input");
}

function focusHelperStep4() {
  if (getEntryMode() !== "transcript_missing") {
    return;
  }
  const transcriptField = elements.transcriptField;
  if (transcriptField?.scrollIntoView) {
    transcriptField.scrollIntoView({ behavior: "auto", block: "start" });
  }
  if (elements.transcriptText?.focus) {
    elements.transcriptText.focus({ preventScroll: true });
  }
}

async function loadWorkspace() {
  const stored = await getStorageArea().get([WORKSPACE_KEY]);
  const ws = stored[WORKSPACE_KEY] || null;
  if (!ws) return false;
  const reopenMode = deriveWorkspaceReopenMode(ws);
  if (reopenMode === "start_over") {
    await clearPersistedWorkspaceDraft();
    resetWorkspaceDraftInputs();
    return false;
  }
  if (reopenMode !== "resume") {
    return false;
  }
  clearError();
  resetDerivedPipelineState({ progressStage: "-", progressStatus: getInterfaceCopy().idleStatus, progressValue: 0 });
  const restored = restoreSnapshotState(ws, { restoreArtifactSummaryMode: "ifPresent" });
  if (restored.isStale) {
    resetDerivedPipelineState({
      progressStage:
        currentInterfaceLanguage === "en"
          ? "Previous results do not match the current source"
          : "检测到旧结果与当前源不一致",
      progressStatus: getInterfaceCopy().idleStatus,
      progressValue: 0,
    });
  }
  shouldFocusHelperTranscriptOnLoad = getEntryMode() === "transcript_missing";
  switchView("input");
  return true;
}

// -----------------------------------------------------------------------------
// Initialization
// -----------------------------------------------------------------------------
function showSettingsFeedback(message, isError = false) {
  elements.settingsFeedback.textContent = message;
  elements.settingsFeedback.style.color = isError ? "var(--error)" : "var(--muted)";
}

async function init() {
  const internalBuildConfig = await loadInternalBuildConfig();
  hostedBetaEnabled = internalBuildConfig.hostedBetaEnabled;
  if (internalBuildConfig.hostedBetaBackendUrl) {
    try {
      defaultBetaBackendUrl = normalizeBackendBaseUrl(internalBuildConfig.hostedBetaBackendUrl);
    } catch (error) {
      console.error("Ignoring invalid INTERNAL_HOSTED_BETA_BACKEND_URL and falling back to the default hosted backend URL.", error);
      defaultBetaBackendUrl = DEFAULT_BETA_BACKEND_URL;
    }
  }
  debugCaptureEnabled = internalBuildConfig.debugCaptureEnabled;
  if (debugCaptureEnabled) {
    const backendUrl = internalBuildConfig.debugCaptureBackendUrl || internalBuildConfig.hostedBetaBackendUrl;
    if (backendUrl) {
      try {
        debugCaptureBackendUrl = normalizeBackendBaseUrl(backendUrl);
      } catch (error) {
        console.warn("Ignoring invalid INTERNAL_DEBUG_CAPTURE_BACKEND_URL and falling back to the default backend URL.", error);
        debugCaptureBackendUrl = DEFAULT_BETA_BACKEND_URL;
      }
    } else {
      debugCaptureBackendUrl = DEFAULT_BETA_BACKEND_URL;
    }
  }
  elements.transcriptText.maxLength = LLM_INPUT_MAX_CHARS;
  applyInterfaceLanguage("zh-CN");
  if (elements.launchModeHostedBetaOption) {
    elements.launchModeHostedBetaOption.disabled = !hostedBetaEnabled;
    elements.launchModeHostedBetaOption.textContent = getHostedBetaOptionLabel({
      hostedBetaEnabled,
    });
  }
  
  // Events
  elements.form.addEventListener("submit", (event) => {
    event.preventDefault();
    startPipeline("notes");
  });
  elements.entryModeTabReady?.addEventListener("click", () => {
    setEntryMode("transcript_ready", { persist: true });
    elements.transcriptText.focus();
  });
  elements.entryModeTabHelper?.addEventListener("click", () => {
    setEntryMode("transcript_missing", { persist: true });
    elements.episodeUrl.focus();
  });
  elements.downloadAudio.addEventListener("click", async () => {
    try {
      clearError();
      await downloadCurrentSourceAudio();
      renderSourceImportFeedback(
        currentInterfaceLanguage === "en"
          ? "Audio download started. After it finishes, upload the audio to a transcription tool, then paste the transcript back here."
          : "音频下载已开始。下载完成后，把音频上传到转文字平台，拿到逐字稿后再粘贴回来。",
        "success",
      );
    } catch (error) {
      renderError(error instanceof Error ? error.message : "音频下载失败。", { surface: "input" });
    }
  });
  elements.importSource.addEventListener("click", async () => {
    try {
      clearError();
      if (autoImportTimer) {
        clearTimeout(autoImportTimer);
        autoImportTimer = null;
      }
      setImportSourceButtonState("loading");
      await importSourceFromCurrentUrl({ interactive: true });
      setImportSourceButtonState("success");
      await persistWorkspace();
    } catch (error) {
      setImportSourceButtonState("idle");
      const errorState = buildSourceImportFeedbackState({
        phase: "error",
        errorMessage: error instanceof Error ? error.message : "导入来源失败。",
        interfaceLanguage: currentInterfaceLanguage,
      });
      renderSourceImportFeedback(errorState.message, errorState.tone);
      renderError(error instanceof Error ? error.message : (currentInterfaceLanguage === "en" ? "Source import failed." : "导入来源失败。"), { surface: "input" });
    }
  });
  elements.uploadTranscript.addEventListener("click", () => {
    clearError();
    elements.uploadTranscriptInput.value = "";
    elements.uploadTranscriptInput.click();
  });
  elements.uploadTranscriptInput.addEventListener("change", async () => {
    const [file] = Array.from(elements.uploadTranscriptInput.files || []);
    if (!file) {
      return;
    }
    try {
      clearError();
      const loadingState = buildTranscriptFeedbackState({ phase: "loading", interfaceLanguage: currentInterfaceLanguage });
      renderTranscriptFeedback(loadingState.message, loadingState.tone);
      await importTranscriptFile(file);
      await persistWorkspace();
      const successState = buildTranscriptFeedbackState({
        phase: "success",
        fileName: file.name,
        interfaceLanguage: currentInterfaceLanguage,
      });
      renderTranscriptFeedback(successState.message, successState.tone);
    } catch (error) {
      const errorState = buildTranscriptFeedbackState({
        phase: "error",
        errorMessage: error instanceof Error ? error.message : "逐字稿文件读取失败，请重试或改用粘贴文本",
        interfaceLanguage: currentInterfaceLanguage,
      });
      renderTranscriptFeedback(errorState.message, errorState.tone);
      renderError(error instanceof Error ? error.message : "逐字稿文件读取失败，请重试或改用粘贴文本", { surface: "input" });
    } finally {
      elements.uploadTranscriptInput.value = "";
    }
  });
  elements.inspectTranscript?.addEventListener("click", async () => {
    const transcriptText = elements.transcriptText.value.trim();
    if (!transcriptText) {
      renderError(
        currentInterfaceLanguage === "en"
          ? "Paste transcript text or upload a .txt transcript file before inspecting."
          : "请先粘贴逐字稿，或上传 .txt 逐字稿文档，再检查内容。",
      );
      return;
    }
    clearError();
    renderNormalizedTranscript(normalizeTranscriptInput(transcriptText, getBaseGeneratedTitle()));
    runtimeState.setDerivedSourceFingerprint(getCurrentSourceFingerprint());
    await persistWorkspace();
    openModal("modal-transcript");
  });
  
  elements.resetPipeline.addEventListener("click", () => {
    if (isPipelineRunning) return;
    clearError();
    resetPipelineUI();
    persistWorkspace().catch(console.error);
    switchView("input");
  });
  
  // Modal toggles
  elements.openHistoryBtn.addEventListener("click", () => { openModal("modal-history"); renderHistoryList(); });
  elements.openSettingsBtn.addEventListener("click", () => openModal("modal-settings"));
  elements.btns.viewNotes?.addEventListener("click", () => openModal("modal-notes"));
  elements.btns.viewDraft?.addEventListener("click", () => openModal("modal-draft"));

  for (const [stepKey, btn] of Object.entries(elements.processBtns)) {
    btn?.addEventListener("click", () => { renderProcessView(stepKey); openModal("modal-process"); });
  }

  elements.closeModalBtns.forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.getAttribute("data-target");
      if(target) document.getElementById(target).classList.remove("open");
      elements.modalOverlay.classList.add("hidden");
    });
  });
  elements.modalOverlay.addEventListener("click", closeAllModals);

  // Settings
  elements.launchMode.addEventListener("change", () => {
    updateSettingsModeUi(elements.launchMode.value);
    if (getLaunchMode(elements.launchMode.value) === "hosted_beta" && hostedBetaEnabled) {
      renderBetaStatusMessage(
        currentInterfaceLanguage === "en"
          ? "Hosted Beta is enabled. Saving settings will refresh today's quota."
          : "托管模式已启用。保存设置后会检查今日额度。",
      );
    }
  });

  elements.saveSettings.addEventListener("click", async () => {
    try {
      elements.saveSettings.disabled = true;
      elements.saveSettings.textContent = currentInterfaceLanguage === "en" ? "Saving..." : "保存中...";
      const settings = await saveSettings();
      await refreshBetaQuota(settings);
      showSettingsFeedback(
        isHostedBetaMode(settings)
          ? (currentInterfaceLanguage === "en" ? "Hosted Beta settings saved." : "托管模式设置已保存！")
          : (currentInterfaceLanguage === "en" ? "Model settings saved." : "模型设置已保存！"),
      );
      setTimeout(closeAllModals, 1000);
    } catch (error) {
      showSettingsFeedback(error instanceof Error ? `保存失败：${error.message}` : "保存失败。", true);
    } finally {
      elements.saveSettings.disabled = false;
      elements.saveSettings.textContent = currentInterfaceLanguage === "en" ? "Save settings" : "保存设置";
    }
  });

  // Prompts (read-only)
  elements.openPromptsBtn?.addEventListener("click", () => openModal("modal-prompts"));
  
  // Watch inputs
  elements.title.addEventListener("input", () => {
    setSourceImportPanelVisibility(Boolean(getCurrentSourceImport()) || Boolean(elements.title.value.trim()));
    renderResolvedTitlePreview();
    scheduleWorkspaceSave();
  });

  elements.episodeUrl.addEventListener("input", () => {
    const sourceUrl = elements.episodeUrl.value.trim();
    if (!sourceUrl) {
      clearAutoImportState();
      clearCurrentSourceImport();
      setImportSourceButtonState("idle");
    } else if (!isSourceImportUsableForUrl(getCurrentSourceImport(), sourceUrl)) {
      lastAutoImportedSourceUrl = "";
      clearCurrentSourceImport();
      setImportSourceButtonState("idle");
      const staleState = buildSourceImportFeedbackState({ phase: "stale", interfaceLanguage: currentInterfaceLanguage });
      renderSourceImportFeedback(staleState.message, staleState.tone);
      scheduleAutoSourceImport();
    }
    renderEntryModeUi();
    invalidateDerivedStateIfSourceChanged();
    scheduleWorkspaceSave();
  });

  elements.transcriptText.addEventListener("input", () => {
    renderEntryModeUi();
    invalidateDerivedStateIfSourceChanged();
    renderResolvedTitlePreview();
    scheduleWorkspaceSave();
  });

  [elements.sourceTitle, elements.canonicalEpisodeUrl, elements.sourceShownotes].forEach((el) => {
    el.addEventListener("input", () => {
      syncCurrentSourceImportFromFields();
      invalidateDerivedStateIfSourceChanged();
      scheduleWorkspaceSave();
    });
  });

  elements.sourceAudioUrl.addEventListener("input", () => {
    syncCurrentSourceImportFromFields();
    scheduleWorkspaceSave();
  });

  // Startup Loads
  await clearLegacyPromptOverrides();
  await loadSettings();
  const didRestoreWorkspace = await loadWorkspace();
  const pendingEntryMode = didRestoreWorkspace ? null : await readPendingEntryMode();
  if (pendingEntryMode) {
    setEntryMode(pendingEntryMode);
    await persistWorkspace();
  } else if (!currentEntryMode) {
    setEntryMode(DEFAULT_ENTRY_MODE);
  }
  renderResolvedTitlePreview();
  renderSourceImportPanelState();
  renderEntryModeUi();
  if (shouldFocusHelperTranscriptOnLoad) {
    shouldFocusHelperTranscriptOnLoad = false;
    requestAnimationFrame(() => focusHelperStep4());
  }
}

void init().catch(console.error);
