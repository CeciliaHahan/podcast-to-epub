import assert from "node:assert/strict";

import {
  buildSourceContextFromImport,
  importSourceFromUrl,
  importXiaoyuzhouEpisodeFromUrl,
  isSourceImportUsableForUrl,
  normalizeImportedSource,
  normalizeSupportedSourceUrl,
  normalizeXiaoyuzhouEpisodeUrl,
  parseXiaoyuzhouEpisodeHtml,
  serializeSourceContextForPrompt,
} from "../extension/sidepanel/source-import.js";

{
  const normalized = normalizeXiaoyuzhouEpisodeUrl("https://www.xiaoyuzhoufm.com/episode/65c616667d0d015e04c52390#comments");
  assert.equal(normalized, "https://www.xiaoyuzhoufm.com/episode/65c616667d0d015e04c52390");
}

{
  assert.throws(() => normalizeXiaoyuzhouEpisodeUrl("https://example.com/episode/1"), /只支持小宇宙单集链接/);
}

{
  assert.equal(
    normalizeSupportedSourceUrl("https://www.xiaoyuzhoufm.com/episode/65c616667d0d015e04c52390#comments"),
    "https://www.xiaoyuzhoufm.com/episode/65c616667d0d015e04c52390",
  );
}

{
  assert.throws(
    () => normalizeSupportedSourceUrl("https://www.youtube.com/watch?v=jNQXAC9IVRw"),
    /只支持小宇宙单集链接/,
  );
}

{
  const imported = parseXiaoyuzhouEpisodeHtml(
    `
      <html>
        <head>
          <title>示例标题 - 小宇宙</title>
          <link rel="canonical" href="https://www.xiaoyuzhoufm.com/episode/abc123" />
          <meta property="og:title" content="OpenGraph 标题" />
          <meta property="og:audio" content="https://audio.example.com/a.mp3" />
          <script name="schema:podcast-show" type="application/ld+json">
            {"url":"https://www.xiaoyuzhoufm.com/episode/abc123","name":"节目标题","description":"第一行\\n第二行","associatedMedia":{"contentUrl":"https://audio.example.com/b.mp3"}}
          </script>
        </head>
      </html>
    `,
    { requestedUrl: "https://www.xiaoyuzhoufm.com/episode/abc123" },
  );
  assert.equal(imported.sourceTitle, "节目标题");
  assert.equal(imported.canonicalEpisodeUrl, "https://www.xiaoyuzhoufm.com/episode/abc123");
  assert.equal(imported.audioUrl, "https://audio.example.com/b.mp3");
  assert.equal(imported.shownotesText, "第一行\n第二行");
  assert.equal(imported.transcriptStatus, "imported_without_transcript");
}

{
  const source = normalizeImportedSource({
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
    canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
    sourceTitle: "节目标题",
    shownotesText: "第一行\n第二行",
    audioUrl: "https://audio.example.com/a.mp3",
  });
  assert.equal(isSourceImportUsableForUrl(source, "https://www.xiaoyuzhoufm.com/episode/abc123"), true);
  const context = buildSourceContextFromImport(source);
  assert.deepEqual(context, {
    sourceType: "xiaoyuzhou_episode",
    canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
    trustedTitle: "节目标题",
    shownotesText: "第一行\n第二行",
  });
  assert.match(serializeSourceContextForPrompt(context), /trusted_title: 节目标题/);
}

{
  const source = normalizeImportedSource({
    sourceType: "youtube_video",
    sourceUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    canonicalEpisodeUrl: "https://www.youtube.com/watch?v=jNQXAC9IVRw",
    sourceTitle: "Me at the zoo",
    shownotesText: "A short description",
  });
  assert.equal(source.sourceType, "xiaoyuzhou_episode");
}

{
  const imported = await importXiaoyuzhouEpisodeFromUrl("https://www.xiaoyuzhoufm.com/episode/abc123", {
    fetchImpl: async () => ({
      ok: true,
      text: async () => `
        <html>
          <head>
            <link rel="canonical" href="https://www.xiaoyuzhoufm.com/episode/abc123" />
            <meta property="og:title" content="节目标题" />
            <script name="schema:podcast-show" type="application/ld+json">
              {"url":"https://www.xiaoyuzhoufm.com/episode/abc123","name":"节目标题","description":"shownotes"}
            </script>
          </head>
        </html>
      `,
    }),
  });
  assert.equal(imported.sourceTitle, "节目标题");
}

{
  const imported = await importSourceFromUrl("https://www.xiaoyuzhoufm.com/episode/abc123", {
    fetchImpl: async () => ({
      ok: true,
      text: async () => `
        <html>
          <head>
            <link rel="canonical" href="https://www.xiaoyuzhoufm.com/episode/abc123" />
            <meta property="og:title" content="节目标题" />
            <script name="schema:podcast-show" type="application/ld+json">
              {"url":"https://www.xiaoyuzhoufm.com/episode/abc123","name":"节目标题","description":"shownotes"}
            </script>
          </head>
        </html>
      `,
    }),
  });
  assert.equal(imported.sourceTitle, "节目标题");
  assert.equal(imported.transcriptText, "");
}

{
  await assert.rejects(
    () => importSourceFromUrl("https://www.youtube.com/watch?v=jNQXAC9IVRw", {
      fetchImpl: async () => {
        throw new Error("should not fetch");
      },
    }),
    /只支持小宇宙单集链接/,
  );
}

console.log("source import guards: ok");
