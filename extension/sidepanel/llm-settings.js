export const DEFAULT_LLM_SETTINGS = {
  llmBaseUrl: "https://openrouter.ai/api/v1",
  llmModel: "google/gemini-3-flash-preview",
  llmApiKey: "",
  reasoningEffort: "medium",
};

const SUPPORTED_LLM_HOSTS = new Set(["openrouter.ai", "api.openai.com"]);
const REASONING_EFFORT_VALUES = new Set(["none", "minimal", "low", "medium", "high", "xhigh"]);

export function normalizeReasoningEffort(value) {
  const normalized = String(value || DEFAULT_LLM_SETTINGS.reasoningEffort).trim().toLowerCase();
  return REASONING_EFFORT_VALUES.has(normalized) ? normalized : DEFAULT_LLM_SETTINGS.reasoningEffort;
}

export function normalizeLlmBaseUrl(input) {
  const baseUrl = String(input || DEFAULT_LLM_SETTINGS.llmBaseUrl).trim().replace(/\/$/, "");
  let parsed;
  try {
    parsed = new URL(baseUrl);
  } catch (_error) {
    throw new Error("模型 Base URL 不是合法网址。");
  }
  if (!SUPPORTED_LLM_HOSTS.has(parsed.hostname)) {
    throw new Error("当前扩展只允许连接 OpenRouter 或 OpenAI 官方接口。若要接别的兼容端点，请先把 host_permissions 加进 manifest。");
  }
  return baseUrl;
}
