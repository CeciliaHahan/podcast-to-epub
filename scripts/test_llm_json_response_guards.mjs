import assert from "node:assert/strict";

import {
  normalizeCompletionContent,
  parseJsonFromCompletionContent,
} from "../extension/sidepanel/llm-client.js";

{
  const parsed = parseJsonFromCompletionContent('{"title":"ok","sections":[]}');
  assert.equal(parsed.strategy, "raw_content");
  assert.equal(parsed.parsed.title, "ok");
}

{
  const parsed = parseJsonFromCompletionContent('下面是结果：\n{"title":"wrapped","sections":[]}\n请查收。');
  assert.equal(parsed.strategy, "first_json_object");
  assert.equal(parsed.parsed.title, "wrapped");
}

{
  const parsed = parseJsonFromCompletionContent('```json\n{"title":"fenced","sections":[]}\n```');
  assert.equal(parsed.strategy, "fenced_code_block");
  assert.equal(parsed.parsed.title, "fenced");
}

{
  const normalized = normalizeCompletionContent([
    { type: "output_text", text: "前言\n" },
    { type: "output_text", text: '{"title":"array","sections":[]}' },
  ]);
  assert.match(normalized, /array/);
  const parsed = parseJsonFromCompletionContent([
    { type: "output_text", text: "前言\n" },
    { type: "output_text", text: '{"title":"array","sections":[]}' },
  ]);
  assert.equal(parsed.parsed.title, "array");
}

assert.throws(
  () => parseJsonFromCompletionContent(""),
  /模型返回为空，没拿到 JSON 内容。/,
);

assert.throws(
  () => parseJsonFromCompletionContent('{"title":"broken","sections":[}'),
  /模型返回了内容，但 JSON 解析失败：/,
);

console.log("llm json response guards: ok");
