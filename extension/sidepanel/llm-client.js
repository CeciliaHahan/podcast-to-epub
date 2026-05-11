import { DEFAULT_LLM_SETTINGS, normalizeLlmBaseUrl, normalizeReasoningEffort } from "./llm-settings.js";

const LLM_TIMEOUT_MS = 180_000;
const LLM_JSON_RETRY_LIMIT = 1;
const OPENROUTER_HEADERS = {
  "HTTP-Referer": "https://chrome-extension.local/podcast-to-epub",
  "X-Title": "Podcast to EPUB",
};

function buildPreview(input, maxLength = 240) {
  return String(input || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function extractFirstJsonObject(input) {
  let depth = 0;
  let start = -1;
  let inString = false;
  let escaped = false;
  for (let index = 0; index < input.length; index += 1) {
    const char = input[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === "\"") {
        inString = false;
      }
      continue;
    }
    if (char === "\"") {
      inString = true;
      continue;
    }
    if (char === "{") {
      if (depth === 0) {
        start = index;
      }
      depth += 1;
      continue;
    }
    if (char === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        return input.slice(start, index + 1);
      }
    }
  }
  return null;
}

export function normalizeCompletionContent(content) {
  if (typeof content === "string") {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") {
          return part;
        }
        if (typeof part?.text === "string") {
          return part.text;
        }
        if (typeof part?.content === "string") {
          return part.content;
        }
        return "";
      })
      .filter(Boolean)
      .join("\n");
  }
  return "";
}

function extractJsonCodeBlock(input) {
  const match = String(input || "").match(/```(?:json)?\s*([\s\S]*?)```/i);
  return match?.[1]?.trim() || null;
}

function removeTrailingCommas(input) {
  return String(input || "").replace(/,\s*([}\]])/g, "$1");
}

function sanitizeJsonCandidate(input) {
  return removeTrailingCommas(String(input || "").replace(/^\uFEFF/, "").trim());
}

function tryParseCandidate(candidate, strategy) {
  const raw = String(candidate || "").trim();
  if (!raw) {
    return null;
  }

  try {
    return {
      parsed: JSON.parse(raw),
      strategy,
      repaired: false,
    };
  } catch (error) {
    const sanitized = sanitizeJsonCandidate(raw);
    if (sanitized && sanitized !== raw) {
      try {
        return {
          parsed: JSON.parse(sanitized),
          strategy,
          repaired: true,
        };
      } catch (_sanitizedError) {
        // Fall through to the original parse error below.
      }
    }
    return {
      error,
      strategy,
      repaired: false,
    };
  }
}

export function parseJsonFromCompletionContent(content) {
  const normalized = normalizeCompletionContent(content).trim();
  if (!normalized) {
    const error = new Error("模型返回为空，没拿到 JSON 内容。");
    error.parseDiagnostics = {
      contentType: Array.isArray(content) ? "array" : typeof content,
      contentPreview: "",
      attemptedStrategies: [],
    };
    throw error;
  }

  const candidateEntries = [
    { strategy: "raw_content", value: normalized },
    { strategy: "fenced_code_block", value: extractJsonCodeBlock(normalized) },
    { strategy: "first_json_object", value: extractFirstJsonObject(normalized) },
  ];

  const seen = new Set();
  const attempts = [];
  let lastError = null;

  for (const entry of candidateEntries) {
    const value = String(entry.value || "").trim();
    if (!value || seen.has(value)) {
      continue;
    }
    seen.add(value);
    const result = tryParseCandidate(value, entry.strategy);
    if (!result) {
      continue;
    }
    attempts.push({
      strategy: result.strategy,
      repaired: result.repaired,
      candidatePreview: buildPreview(value, 120),
      ok: !result.error,
      error: result.error ? String(result.error.message || result.error) : null,
    });
    if (!result.error) {
      return {
        parsed: result.parsed,
        strategy: result.strategy,
        repaired: result.repaired,
        attempts,
        contentPreview: buildPreview(normalized),
      };
    }
    lastError = result.error;
  }

  const detail = lastError instanceof Error ? lastError.message : "unknown parse failure";
  const error = new Error(`模型返回了内容，但 JSON 解析失败：${detail}。内容预览：${buildPreview(normalized)}`);
  error.parseDiagnostics = {
    contentType: Array.isArray(content) ? "array" : typeof content,
    contentPreview: buildPreview(normalized),
    attemptedStrategies: attempts,
  };
  throw error;
}

async function readJsonResponse(response) {
  try {
    return await response.json();
  } catch (_error) {
    return null;
  }
}

export async function callJsonChatCompletion(params) {
  const apiKey = String(params.settings?.llmApiKey || "").trim();
  if (!apiKey) {
    throw new Error("请先在模型设置里填写 API key。");
  }

  const baseUrl = normalizeLlmBaseUrl(params.settings?.llmBaseUrl);
  const endpoint = `${baseUrl}/chat/completions`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  const headers = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };
  if (baseUrl.includes("openrouter.ai")) {
    Object.assign(headers, OPENROUTER_HEADERS);
  }
  const reasoningEffort = normalizeReasoningEffort(params.settings?.reasoningEffort);
  const requestBody = {
    model: params.settings.llmModel,
    temperature: params.temperature,
    response_format: { type: "json_object" },
    messages: [
      {
        role: "system",
        content: params.systemPrompt,
      },
      {
        role: "user",
        content: params.prompt,
      },
    ],
  };
  if (baseUrl.includes("openrouter.ai")) {
    requestBody.reasoning = { effort: reasoningEffort };
  }

  try {
    for (let attempt = 0; attempt <= LLM_JSON_RETRY_LIMIT; attempt += 1) {
      const isRetry = attempt > 0;
      const attemptMessages = isRetry
        ? [
            ...requestBody.messages,
            {
              role: "user",
              content: "上一次回复没有被系统解析成功。现在请只返回一个合法 JSON 对象，不要 markdown，不要解释，不要额外文字。",
            },
          ]
        : requestBody.messages;

      params.pushStage({
        stage: "llm_request",
        config: {
          endpoint,
          model: params.settings.llmModel,
          temperature: params.temperature,
          response_format: "json_object",
          reasoning: baseUrl.includes("openrouter.ai") ? { effort: reasoningEffort } : null,
          attempt: attempt + 1,
          retry_after_parse_failure: isRetry,
        },
        input: {
          prompt_preview: params.prompt,
        },
      });

      const response = await fetch(endpoint, {
        method: "POST",
        signal: controller.signal,
        headers,
        body: JSON.stringify({
          ...requestBody,
          messages: attemptMessages,
        }),
      });

      const payload = await readJsonResponse(response);
      const content = payload?.choices?.[0]?.message?.content;
      const normalizedContent = normalizeCompletionContent(content);
      params.pushStage({
        stage: "llm_response",
        output: {
          attempt: attempt + 1,
          http_status: response.status,
          raw_content_preview: buildPreview(normalizedContent),
          content_type: Array.isArray(content) ? "array" : typeof content,
        },
      });

      if (!response.ok) {
        const message =
          payload?.error?.message ||
          payload?.error?.code ||
          buildPreview(normalizedContent, 300) ||
          `HTTP ${response.status}`;
        throw new Error(`模型请求失败：${message}`);
      }

      try {
        const parsedResult = parseJsonFromCompletionContent(content);
        params.pushStage({
          stage: "llm_parse",
          output: {
            attempt: attempt + 1,
            parse_ok: true,
            strategy: parsedResult.strategy,
            repaired: parsedResult.repaired,
          },
        });
        return {
          endpoint,
          parsed: parsedResult.parsed,
        };
      } catch (parseError) {
        const diagnostics = parseError?.parseDiagnostics || null;
        params.pushStage({
          stage: "llm_parse",
          output: {
            attempt: attempt + 1,
            parse_ok: false,
            error_message: parseError instanceof Error ? parseError.message : String(parseError),
            diagnostics,
          },
        });
        if (attempt >= LLM_JSON_RETRY_LIMIT) {
          throw parseError;
        }
      }
    }

    throw new Error("模型 JSON 解析重试后仍失败。");
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error("模型请求超时了，请稍后重试。");
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
