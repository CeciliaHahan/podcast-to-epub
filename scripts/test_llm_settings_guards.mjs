#!/usr/bin/env node

import assert from "node:assert/strict";

import {
  DEFAULT_LLM_SETTINGS,
  normalizeLlmBaseUrl,
  normalizeReasoningEffort,
} from "../extension/sidepanel/llm-settings.js";

{
  assert.equal(
    normalizeLlmBaseUrl("https://openrouter.ai/api/v1/"),
    "https://openrouter.ai/api/v1",
  );
  assert.equal(
    normalizeLlmBaseUrl("https://api.openai.com/v1"),
    "https://api.openai.com/v1",
  );
}

{
  assert.throws(
    () => normalizeLlmBaseUrl("https://example.com/v1"),
    /当前扩展只允许连接 OpenRouter 或 OpenAI 官方接口/,
  );
  assert.throws(
    () => normalizeLlmBaseUrl("not-a-url"),
    /模型 Base URL 不是合法网址/,
  );
}

{
  assert.equal(normalizeReasoningEffort("HIGH"), "high");
  assert.equal(normalizeReasoningEffort("minimal"), "minimal");
  assert.equal(
    normalizeReasoningEffort("not-supported"),
    DEFAULT_LLM_SETTINGS.reasoningEffort,
  );
}

console.log("llm settings guards: ok");
