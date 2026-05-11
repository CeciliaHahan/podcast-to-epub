import dotenv from "dotenv";

dotenv.config();

const DEFAULT_LLM_BASE_URL = "https://openrouter.ai/api/v1";
const DEFAULT_LLM_MODEL = "google/gemini-3-flash-preview";

function firstNonEmpty(...values) {
  for (const value of values) {
    if (typeof value === "string" && value.trim().length > 0) {
      return value.trim();
    }
  }
  return "";
}

function optionalNumber(...values) {
  for (const value of values) {
    if (value === undefined || value === null || value === "") {
      continue;
    }
    const parsed = Number(value);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return undefined;
}

export const config = {
  host: process.env.HOST ?? "0.0.0.0",
  port: Number(process.env.PORT ?? 8080),
  databaseUrl: process.env.DATABASE_URL ?? "",
  databaseEnabled: Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0),
  betaDailyEbookLimit: Number(process.env.BETA_DAILY_EBOOK_LIMIT ?? 5),
  quotaTimezone: process.env.QUOTA_TIMEZONE ?? "Asia/Shanghai",
  publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://localhost:${Number(process.env.PORT ?? 8080)}`,
  llmApiKey: process.env.OPENROUTER_API_KEY ?? process.env.OPENAI_API_KEY ?? "",
  llmBaseUrl: firstNonEmpty(process.env.LLM_BASE_URL, process.env.OPENAI_BASE_URL) || DEFAULT_LLM_BASE_URL,
  llmModel: firstNonEmpty(process.env.LLM_MODEL, process.env.OPENAI_MODEL) || DEFAULT_LLM_MODEL,
  llmReasoningEffort: firstNonEmpty(process.env.LLM_REASONING_EFFORT, process.env.OPENAI_REASONING_EFFORT) || "medium",
  llmTemperature: optionalNumber(process.env.LLM_TEMPERATURE, process.env.OPENAI_TEMPERATURE),
  debugCaptureEnabled: process.env.DEBUG_CAPTURE_ENABLED === "true",
  runtimeVersion:
    firstNonEmpty(
      process.env.RAILWAY_GIT_COMMIT_SHA,
      process.env.VERCEL_GIT_COMMIT_SHA,
      process.env.RENDER_GIT_COMMIT,
      process.env.COMMIT_SHA,
      process.env.SOURCE_VERSION,
      process.env.RAILWAY_DEPLOYMENT_ID,
    ) || "dev-local",
  runtimeEnvironment: firstNonEmpty(process.env.RAILWAY_ENVIRONMENT, process.env.NODE_ENV) || "development",
};
