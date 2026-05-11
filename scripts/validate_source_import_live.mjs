#!/usr/bin/env node

import { importXiaoyuzhouEpisodeFromUrl } from "../extension/sidepanel/source-import.js";

function summarizeResult(entry, imported) {
  const shownotesLength = String(imported.shownotesText || "").trim().length;
  return [
    `OK  ${entry.label || entry.url}`,
    `  url: ${entry.url}`,
    `  canonical: ${imported.canonicalEpisodeUrl || "-"}`,
    `  title: ${imported.sourceTitle || "-"}`,
    `  shownotes_chars: ${shownotesLength}`,
    `  audio: ${imported.audioUrl ? "yes" : "no"}`,
  ].join("\n");
}

function summarizeFailure(entry, error) {
  return [
    `FAIL ${entry.label || entry.url}`,
    `  url: ${entry.url}`,
    `  error: ${error instanceof Error ? error.message : String(error)}`,
  ].join("\n");
}

async function browserLikeFetch(url, options = {}) {
  const headers = new Headers(options.headers || {});
  if (!headers.has("accept")) {
    headers.set("accept", "text/html,application/xhtml+xml");
  }
  headers.set(
    "user-agent",
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Safari/537.36",
  );
  headers.set("accept-language", "zh-CN,zh;q=0.9,en;q=0.8");
  headers.set("referer", "https://www.xiaoyuzhoufm.com/");
  return fetch(url, {
    ...options,
    headers,
  });
}

async function main() {
  const cliUrls = process.argv.slice(2).map((url) => ({ label: url, url }));
  const samples = cliUrls;
  if (!samples.length) {
    throw new Error("请显式传入要验证的小宇宙 episode URL。公开仓库不包含私有 source-import 样本清单。");
  }

  let failedCount = 0;
  console.log(`validating ${samples.length} xiaoyuzhou source imports...\n`);

  for (const entry of samples) {
    try {
      const imported = await importXiaoyuzhouEpisodeFromUrl(entry.url, {
        fetchImpl: browserLikeFetch,
      });
      console.log(`${summarizeResult(entry, imported)}\n`);
    } catch (error) {
      failedCount += 1;
      console.log(`${summarizeFailure(entry, error)}\n`);
    }
  }

  if (failedCount > 0) {
    process.exitCode = 1;
    console.error(`source import live validation failed for ${failedCount}/${samples.length} sample(s).`);
    return;
  }

  console.log("source import live validation: ok");
}

await main();
