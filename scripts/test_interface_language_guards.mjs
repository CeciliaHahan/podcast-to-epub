import assert from "node:assert/strict";

import {
  DEFAULT_INTERFACE_LANGUAGE,
  INTERFACE_LANGUAGE_KEY,
  inferTranscriptContentLanguage,
  loadInterfaceLanguage,
  normalizeInterfaceLanguage,
  persistInterfaceLanguage,
} from "../extension/shared/interface-language.js";

assert.equal(DEFAULT_INTERFACE_LANGUAGE, "zh-CN");
assert.equal(INTERFACE_LANGUAGE_KEY, "pte_interface_language_v1");
assert.equal(normalizeInterfaceLanguage("en"), "en");
assert.equal(normalizeInterfaceLanguage(" zh-CN "), "zh-CN");
assert.equal(normalizeInterfaceLanguage("fr"), "zh-CN");

assert.equal(
  inferTranscriptContentLanguage("主持人：今天我们来聊一下写作、采访和播客整理。", "en"),
  "zh-CN",
);

assert.equal(
  inferTranscriptContentLanguage(
    "Host: Today we are talking about writing, interviews, and how to turn a long conversation into a readable ebook for busy people.",
    "zh-CN",
  ),
  "en",
);

assert.equal(
  inferTranscriptContentLanguage("", "en"),
  "en",
);

{
  const fakeStorage = {
    state: {},
    async get(keys) {
      const result = {};
      for (const key of keys) {
        result[key] = this.state[key];
      }
      return result;
    },
    async set(payload) {
      Object.assign(this.state, payload);
    },
  };

  assert.equal(await loadInterfaceLanguage(fakeStorage), "zh-CN");
  assert.equal(await persistInterfaceLanguage(fakeStorage, "en"), "en");
  assert.equal(await loadInterfaceLanguage(fakeStorage), "en");
}

console.log("interface language guards: ok");
