import assert from "node:assert/strict";

import { hasResumableHelperWorkspace } from "../extension/popup/popup-state.js";

{
  assert.equal(hasResumableHelperWorkspace(null), false);
  assert.equal(hasResumableHelperWorkspace({}), false);
}

{
  const readyWorkspace = {
    entryMode: "transcript_ready",
    episodeUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
  };
  assert.equal(hasResumableHelperWorkspace(readyWorkspace), false);
}

{
  const completedHelperWorkspace = {
    entryMode: "transcript_missing",
    episodeUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
    artifactSummary: { file_name: "done.epub" },
  };
  assert.equal(hasResumableHelperWorkspace(completedHelperWorkspace), false);
}

{
  const bySourceUrl = {
    entryMode: "transcript_missing",
    episodeUrl: "https://www.xiaoyuzhoufm.com/episode/abc123",
  };
  assert.equal(hasResumableHelperWorkspace(bySourceUrl), true);
}

{
  const byTranscriptText = {
    entryMode: "transcript_missing",
    transcriptText: "主持人：你好",
  };
  assert.equal(hasResumableHelperWorkspace(byTranscriptText), true);
}

{
  const bySourceImport = {
    entryMode: "transcript_missing",
    sourceImport: { sourceTitle: "节目标题" },
  };
  assert.equal(hasResumableHelperWorkspace(bySourceImport), true);
}

console.log("popup state guards: ok");
