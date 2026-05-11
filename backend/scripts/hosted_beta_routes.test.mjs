import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { ZodError } from "zod";
import { createApp } from "../src/app.js";
import { toErrorResponse } from "../src/lib/errors.js";
import { ARTIFACT_METADATA_FILE, cleanupExpiredArtifacts } from "../src/lib/artifactStorage.js";
import { createBetaRouter } from "../src/routes/beta.js";
import { createDebugRouter } from "../src/routes/debug.js";
import { createDownloadsRouter } from "../src/routes/downloads.js";
import { createHostedBetaEpubFromTranscript } from "../src/services/hostedBetaPipeline.js";

const TEST_LIMIT = 5;
const DEVICE_ID = "dev_test_device_123";

function createRequestPayload(overrides = {}) {
  return {
    device_id: DEVICE_ID,
    extension_version: "0.1.0",
    title: "测试播客",
    source_title: "测试播客原始标题",
    language: "zh-CN",
    transcript_text: "主持人：今天我们测试 hosted beta 路由。\n嘉宾：重点是额度、回滚和下载。",
    metadata: {
      episode_url: "https://example.com/episodes/test",
    },
    compliance_declaration: {
      for_personal_or_authorized_use_only: true,
      no_commercial_use: true,
    },
    ...overrides,
  };
}

function getRouteHandler(router, method, routePath) {
  const normalizedMethod = method.toLowerCase();
  for (const layer of router.stack) {
    if (!layer.route) {
      continue;
    }
    if (layer.route.path === routePath && layer.route.methods[normalizedMethod]) {
      return layer.route.stack.at(-1)?.handle;
    }
  }
  throw new Error(`Route not found: ${method.toUpperCase()} ${routePath}`);
}

async function invokeRoute({ router, method, routePath, body = {}, params = {}, query = {} }) {
  const handle = getRouteHandler(router, method, routePath);
  const response = {
    statusCode: 200,
    headers: {},
    body: null,
    downloadFileName: null,
  };
  const req = {
    body,
    params,
    query,
  };
  const res = {
    status(code) {
      response.statusCode = code;
      return this;
    },
    json(payload) {
      response.body = payload;
      return this;
    },
    setHeader(name, value) {
      response.headers[String(name).toLowerCase()] = value;
    },
    download(filePath, fileName) {
      response.downloadFileName = fileName;
      response.body = fsSync.readFileSync(filePath, "utf8");
      return this;
    },
  };

  let nextError = null;
  await handle(req, res, (error) => {
    nextError = error;
  });

  if (nextError) {
    if (nextError instanceof ZodError) {
      response.statusCode = 400;
      response.body = {
        error: {
          code: "INVALID_INPUT",
          message: nextError.issues.map((issue) => issue.message).join("; "),
          request_id: "req_validation",
        },
      };
      return response;
    }
    const mapped = toErrorResponse(nextError);
    response.statusCode = mapped.status;
    response.body = mapped.body;
  }

  return response;
}

async function createArtifactsRoot({
  jobId = "job_test_123",
  fileName = "job_test_123.epub",
  token = "secret-token-123",
  expiresAt = new Date(Date.now() + 60_000).toISOString(),
  fileContents = "fake-epub-content",
} = {}) {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-downloads-"));
  const jobDir = path.join(artifactsRoot, jobId);
  await fs.mkdir(jobDir, { recursive: true });
  await fs.writeFile(path.join(jobDir, fileName), fileContents, "utf8");
  await fs.writeFile(
    path.join(jobDir, "artifact-metadata.json"),
    JSON.stringify(
      {
        file_name: fileName,
        expires_at: expiresAt,
        download_token: token,
      },
      null,
      2,
    ),
    "utf8",
  );
  return { artifactsRoot, jobId, fileName, token, fileContents };
}

async function createArtifactJob(artifactsRoot, {
  jobId,
  fileName = `${jobId}.epub`,
  token = `token-${jobId}`,
  expiresAt = new Date(Date.now() + 60_000).toISOString(),
  fileContents = `contents-${jobId}`,
} = {}) {
  const jobDir = path.join(artifactsRoot, jobId);
  await fs.mkdir(jobDir, { recursive: true });
  await fs.writeFile(path.join(jobDir, fileName), fileContents, "utf8");
  await fs.writeFile(
    path.join(jobDir, ARTIFACT_METADATA_FILE),
    JSON.stringify(
      {
        file_name: fileName,
        expires_at: expiresAt,
        download_token: token,
      },
      null,
      2,
    ),
    "utf8",
  );
  return { jobId, fileName, token, expiresAt, fileContents };
}

async function startTestServer(app) {
  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(0, "127.0.0.1", () => resolve(instance));
    instance.on("error", reject);
  });
  const address = server.address();
  return {
    server,
    baseUrl: `http://127.0.0.1:${address.port}`,
  };
}

async function stopTestServer(server) {
  await new Promise((resolve, reject) => {
    server.close((error) => {
      if (error) {
        reject(error);
        return;
      }
      resolve();
    });
  });
}

function createFakeEpubBlob(contents = "hosted-beta-smoke-epub") {
  const bytes = Buffer.concat([
    Buffer.from([0x50, 0x4b, 0x03, 0x04]),
    Buffer.from(contents, "utf8"),
  ]);
  return {
    bytes,
    blob: new Blob([bytes], { type: "application/epub+zip" }),
  };
}

test("POST /beta/bootstrap returns the current quota snapshot", async () => {
  const calls = [];
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async getQuotaSnapshot(deviceId, extensionVersion) {
      calls.push({ deviceId, extensionVersion });
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: 2,
      };
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/bootstrap",
    body: {
      device_id: DEVICE_ID,
      extension_version: "0.1.0",
    },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.ok, true);
  assert.equal(response.body.quota.limit_per_day, TEST_LIMIT);
  assert.equal(response.body.quota.completed_today, 2);
  assert.equal(response.body.quota.remaining_today, 3);

  assert.deepEqual(calls, [{ deviceId: DEVICE_ID, extensionVersion: "0.1.0" }]);
});

test("POST /debug/pipeline-snapshot stores job-aware snapshot metadata", async () => {
  const debugRunsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-debug-runs-"));
  const router = createDebugRouter({ debugRunsRoot, debugCaptureEnabled: true });

  try {
    const response = await invokeRoute({
      router,
      method: "post",
      routePath: "/debug/pipeline-snapshot",
      body: {
        source_import: {
          sourceTitle: "测试节目",
        },
        artifact_summary: {
          file_name: "测试节目.epub",
          download_url: "https://example.com/downloads/run_debug_123/测试节目.epub?token=abc",
        },
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.job_id, "run_debug_123");

    const [dateDir] = await fs.readdir(debugRunsRoot);
    const outputDir = path.join(debugRunsRoot, dateDir);
    const [snapshotFile] = await fs.readdir(outputDir);
    const payload = JSON.parse(await fs.readFile(path.join(outputDir, snapshotFile), "utf8"));
    assert.equal(payload.artifact_summary.job_id, "run_debug_123");
  } finally {
    await fs.rm(debugRunsRoot, { recursive: true, force: true });
  }
});

test("GET /debug/pipeline-snapshot/:job_id returns the newest matching snapshot", async () => {
  const debugRunsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-debug-runs-lookup-"));
  const router = createDebugRouter({ debugRunsRoot, debugCaptureEnabled: true });
  const outputDir = path.join(debugRunsRoot, "2026-04-17");
  await fs.mkdir(outputDir, { recursive: true });

  try {
    const olderPath = path.join(outputDir, "older.json");
    const newerPath = path.join(outputDir, "newer.json");
    await fs.writeFile(
      olderPath,
      JSON.stringify({
        artifact_summary: {
          file_name: "older.epub",
          download_url: "https://example.com/downloads/run_lookup_123/older.epub?token=abc",
        },
      }),
      "utf8",
    );
    await new Promise((resolve) => setTimeout(resolve, 10));
    await fs.writeFile(
      newerPath,
      JSON.stringify({
        artifact_summary: {
          file_name: "newer.epub",
          job_id: "run_lookup_123",
          download_url: "https://example.com/downloads/run_lookup_123/newer.epub?token=def",
        },
        source_import: {
          sourceTitle: "更新版本",
        },
      }),
      "utf8",
    );

    const response = await invokeRoute({
      router,
      method: "get",
      routePath: "/debug/pipeline-snapshot/:job_id",
      params: {
        job_id: "run_lookup_123",
      },
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.ok, true);
    assert.equal(response.body.job_id, "run_lookup_123");
    assert.equal(response.body.file_name, "newer.json");
    assert.equal(response.body.snapshot.source_import.sourceTitle, "更新版本");
  } finally {
    await fs.rm(debugRunsRoot, { recursive: true, force: true });
  }
});

test("POST /beta/epub/from-transcript returns 429 when quota is exhausted", async () => {
  let serviceCalled = false;
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: TEST_LIMIT,
        claimed: false,
      };
    },
    async createHostedBetaEpubFromTranscript() {
      serviceCalled = true;
      return {};
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/epub/from-transcript",
    body: createRequestPayload(),
  });
  assert.equal(response.statusCode, 429);
  assert.equal(response.body.error.code, "DAILY_LIMIT_REACHED");

  assert.equal(serviceCalled, false);
});

test("POST /beta/epub/from-transcript allows the last available slot", async () => {
  let releaseCalled = false;
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: TEST_LIMIT,
        claimed: true,
      };
    },
    async releaseQuotaSlot() {
      releaseCalled = true;
      return {
        deviceId: DEVICE_ID,
        usageDate: "2026-03-25",
        completedCount: TEST_LIMIT - 1,
      };
    },
    async createHostedBetaEpubFromTranscript() {
      return {
        job_id: "job_limit_boundary",
        status: "succeeded",
        created_at: "2026-03-25T09:00:00.000Z",
        artifacts: [],
        stages: [],
      };
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/epub/from-transcript",
    body: createRequestPayload(),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.job_id, "job_limit_boundary");
  assert.equal(response.body.quota.completed_today, TEST_LIMIT);
  assert.equal(response.body.quota.remaining_today, 0);
  assert.equal(releaseCalled, false);
});

test("POST /beta/epub/from-transcript rolls back the claimed slot when generation fails", async () => {
  const released = [];
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId, extensionVersion) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: 1,
        claimed: true,
        extensionVersion,
      };
    },
    async releaseQuotaSlot(deviceId, usageDate) {
      released.push({ deviceId, usageDate });
      return {
        deviceId,
        usageDate,
        completedCount: 0,
      };
    },
    async createHostedBetaEpubFromTranscript() {
      throw new Error("generation failed");
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/epub/from-transcript",
    body: createRequestPayload(),
  });
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.code, "INTERNAL_ERROR");

  assert.deepEqual(released, [{ deviceId: DEVICE_ID, usageDate: "2026-03-25" }]);
});

test("POST /beta/epub/from-transcript surfaces quota rollback failure explicitly", async () => {
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: 1,
        claimed: true,
      };
    },
    async releaseQuotaSlot() {
      throw new Error("release failed");
    },
    async createHostedBetaEpubFromTranscript() {
      throw new Error("generation failed");
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/epub/from-transcript",
    body: createRequestPayload(),
  });
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.error.code, "QUOTA_ROLLBACK_FAILED");
  assert.match(response.body.error.message, /Generation failed/);
  assert.match(response.body.error.message, /quota rollback also failed/);
});

test("POST /beta/epub/from-transcript returns hosted generation output plus updated quota", async () => {
  const serviceCalls = [];
  const router = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: 2,
        claimed: true,
      };
    },
    async createHostedBetaEpubFromTranscript(params) {
      serviceCalls.push(params);
      return {
        job_id: "job_123",
        status: "succeeded",
        created_at: "2026-03-25T09:00:00.000Z",
        artifacts: [
          {
            type: "epub",
            file_name: "job_123.epub",
            size_bytes: 1024,
            expires_at: "2026-03-25T10:00:00.000Z",
            download_url: "https://example.com/downloads/job_123/job_123.epub?token=abc",
          },
        ],
        stages: [],
      };
    },
  });
  const response = await invokeRoute({
    router,
    method: "post",
    routePath: "/epub/from-transcript",
    body: createRequestPayload(),
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.job_id, "job_123");
  assert.equal(response.body.status, "succeeded");
  assert.equal(response.body.quota.completed_today, 2);
  assert.equal(response.body.quota.remaining_today, 3);

  assert.equal(serviceCalls.length, 1);
  assert.equal(serviceCalls[0].title, "测试播客");
  assert.equal(serviceCalls[0].sourceTitle, "测试播客原始标题");
  assert.equal(serviceCalls[0].language, "zh-CN");
});

test("GET /downloads serves a valid artifact when token and expiry match", async () => {
  const fixture = await createArtifactsRoot();
  const router = createDownloadsRouter({ artifactsRoot: fixture.artifactsRoot });
  const response = await invokeRoute({
    router,
    method: "get",
    routePath: "/downloads/:job_id/:file_name",
    params: {
      job_id: fixture.jobId,
      file_name: fixture.fileName,
    },
    query: {
      token: fixture.token,
    },
  });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"] || "", /application\/epub\+zip/);
  assert.equal(response.body, fixture.fileContents);
});

test("GET /downloads rejects invalid or expired download links", async (t) => {
  const validFixture = await createArtifactsRoot({ token: "valid-token-123" });
  const expiredFixture = await createArtifactsRoot({
    jobId: "job_expired_123",
    fileName: "job_expired_123.epub",
    token: "expired-token-123",
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });

  await t.test("invalid token returns 403", async () => {
    const router = createDownloadsRouter({ artifactsRoot: validFixture.artifactsRoot });
    const response = await invokeRoute({
      router,
      method: "get",
      routePath: "/downloads/:job_id/:file_name",
      params: {
        job_id: validFixture.jobId,
        file_name: validFixture.fileName,
      },
      query: {
        token: "wrong-token",
      },
    });
    assert.equal(response.statusCode, 403);
    assert.equal(response.body.error.code, "FORBIDDEN");
  });

  await t.test("expired token returns 410", async () => {
    const router = createDownloadsRouter({ artifactsRoot: expiredFixture.artifactsRoot });
    const response = await invokeRoute({
      router,
      method: "get",
      routePath: "/downloads/:job_id/:file_name",
      params: {
        job_id: expiredFixture.jobId,
        file_name: expiredFixture.fileName,
      },
      query: {
        token: expiredFixture.token,
      },
    });
    assert.equal(response.statusCode, 410);
    assert.equal(response.body.error.code, "ARTIFACT_EXPIRED");
    await assert.rejects(
      fs.stat(path.join(expiredFixture.artifactsRoot, expiredFixture.jobId)),
      /ENOENT/,
    );
  });
});

test("cleanupExpiredArtifacts removes expired jobs and keeps active jobs", async () => {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-cleanup-"));
  await createArtifactJob(artifactsRoot, {
    jobId: "job_expired_keepcheck",
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });
  await createArtifactJob(artifactsRoot, {
    jobId: "job_active_keepcheck",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });

  try {
    const summary = await cleanupExpiredArtifacts({ artifactsRoot });
    assert.equal(summary.deleted_count, 1);
    assert.deepEqual(summary.deleted_job_ids, ["job_expired_keepcheck"]);
    await assert.rejects(
      fs.stat(path.join(artifactsRoot, "job_expired_keepcheck")),
      /ENOENT/,
    );
    const activeStat = await fs.stat(path.join(artifactsRoot, "job_active_keepcheck"));
    assert.equal(activeStat.isDirectory(), true);
  } finally {
    await fs.rm(artifactsRoot, { recursive: true, force: true });
  }
});

test("hosted request writes artifact metadata and serves the generated epub through the download route", async (t) => {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-hosted-flow-"));
  const fakeEpub = createFakeEpubBlob();
  let baseUrl = "";
  await createArtifactJob(artifactsRoot, {
    jobId: "job_expired_before_request",
    expiresAt: new Date(Date.now() - 60_000).toISOString(),
  });
  await createArtifactJob(artifactsRoot, {
    jobId: "job_active_before_request",
    expiresAt: new Date(Date.now() + 60_000).toISOString(),
  });

  const betaRouter = createBetaRouter({
    betaDailyEbookLimit: TEST_LIMIT,
    async claimQuotaSlot(deviceId) {
      return {
        deviceId,
        usageDate: "2026-03-25",
        completedCount: 1,
        claimed: true,
      };
    },
    async releaseQuotaSlot() {
      assert.fail("releaseQuotaSlot should not be called for a successful hosted smoke flow");
    },
    async createHostedBetaEpubFromTranscript(params, overrides = {}) {
      return createHostedBetaEpubFromTranscript(params, {
        ...overrides,
        artifactsRoot,
        publicBaseUrl: baseUrl,
        settings: {
          llmModel: "test-hosted-model",
          reasoningEffort: "medium",
        },
        async createWorkingNotesFromTranscript({ title, transcriptText, language }) {
          return {
            working_notes: {
              title,
              language,
              sections: [
                {
                  heading: "Hosted smoke test",
                  claims: ["Hosted request should persist an artifact that can be downloaded."],
                  evidence: [
                    {
                      speaker: "主持人",
                      text: "重点是确认 request -> artifact -> download 这条链不断。",
                    },
                  ],
                },
              ],
            },
            normalized_transcript: {
              mode: "speaker_turns",
              plainText: transcriptText,
              segments: [],
              speakerRegistry: [],
              dialogueWindows: [],
              stats: {
                named_speaker_count: 2,
              },
            },
            stages: [
              {
                stage: "notes_test_stub",
                input: {},
                config: {},
              },
            ],
          };
        },
        async createBookletDraftFromWorkingNotes({ title, language }) {
          return {
            booklet_draft: {
              title,
              language,
              sections: [
                {
                  heading: "Hosted smoke test",
                  intro: "This is a hosted integration smoke test.",
                  claims: ["A successful hosted request should produce a downloadable EPUB artifact."],
                  evidence: [
                    {
                      speaker: "嘉宾",
                      text: "如果这一步成功，说明 hosted path 的主链路已连通。",
                    },
                  ],
                  dialogue: [
                    {
                      text: "主持人：现在验证 hosted 路径。 嘉宾：重点是 artifact 真写出来并且能下载。",
                    },
                  ],
                },
              ],
            },
            stages: [
              {
                stage: "draft_test_stub",
                input: {},
                config: {},
              },
            ],
          };
        },
        async createEpubFromBookletDraft() {
          return {
            job_id: "job_smoke_123",
            created_at: "2026-03-25T09:00:00.000Z",
            artifacts: [
              {
                file_name: "job_smoke_123.epub",
              },
            ],
            blob: fakeEpub.blob,
            stages: [
              {
                stage: "epub_test_stub",
                input: {},
                config: {},
              },
            ],
          };
        },
      });
    },
  });

  const app = createApp({
    betaRouter,
    downloadsRouter: createDownloadsRouter({ artifactsRoot }),
  });
  const { server, baseUrl: startedBaseUrl } = await startTestServer(app);
  baseUrl = startedBaseUrl;

  t.after(async () => {
    await stopTestServer(server);
    await fs.rm(artifactsRoot, { recursive: true, force: true });
  });

  const response = await fetch(`${baseUrl}/beta/epub/from-transcript`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(createRequestPayload()),
  });

  assert.equal(response.status, 200);
  const payload = await response.json();
  assert.equal(payload.job_id, "job_smoke_123");
  assert.equal(payload.status, "succeeded");
  assert.equal(payload.quota.completed_today, 1);
  assert.equal(payload.quota.remaining_today, 4);

  const artifact = payload.artifacts?.[0];
  assert.ok(artifact, "hosted response should include one artifact");
  assert.equal(artifact.type, "epub");
  assert.equal(artifact.file_name, "job_smoke_123.epub");
  assert.equal(artifact.size_bytes, fakeEpub.bytes.byteLength);
  assert.ok(artifact.download_url, "hosted response should include a download URL");

  const downloadUrl = new URL(artifact.download_url);
  assert.equal(downloadUrl.origin, baseUrl);
  assert.equal(downloadUrl.pathname, "/downloads/job_smoke_123/job_smoke_123.epub");
  assert.ok(downloadUrl.searchParams.get("token"));

  const artifactPath = path.join(artifactsRoot, "job_smoke_123", "job_smoke_123.epub");
  const metadataPath = path.join(artifactsRoot, "job_smoke_123", ARTIFACT_METADATA_FILE);

  const storedArtifact = await fs.readFile(artifactPath);
  assert.deepEqual(storedArtifact, fakeEpub.bytes);

  const metadata = JSON.parse(await fs.readFile(metadataPath, "utf8"));
  assert.equal(metadata.file_name, "job_smoke_123.epub");
  assert.equal(metadata.download_token, downloadUrl.searchParams.get("token"));
  assert.ok(Date.parse(metadata.expires_at) > Date.now());
  await assert.rejects(
    fs.stat(path.join(artifactsRoot, "job_expired_before_request")),
    /ENOENT/,
  );
  const activeJobStat = await fs.stat(path.join(artifactsRoot, "job_active_before_request"));
  assert.equal(activeJobStat.isDirectory(), true);

  const downloadResponse = await fetch(artifact.download_url);
  assert.equal(downloadResponse.status, 200);
  assert.match(downloadResponse.headers.get("content-type") || "", /application\/epub\+zip/);

  const downloadedBytes = Buffer.from(await downloadResponse.arrayBuffer());
  assert.deepEqual(downloadedBytes, fakeEpub.bytes);
  assert.deepEqual(downloadedBytes.subarray(0, 4), Buffer.from([0x50, 0x4b, 0x03, 0x04]));
});

test("createHostedBetaEpubFromTranscript passes source-backed export input into EPUB generation", async (t) => {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-hosted-export-source-"));

  t.after(async () => {
    await fs.rm(artifactsRoot, { recursive: true, force: true });
  });

  let capturedEpubPayload = null;
  await createHostedBetaEpubFromTranscript({
    title: "自动标题",
    sourceTitle: "源标题",
    language: "zh-CN",
    transcriptText: "发言人1：hello",
    metadata: {
      episode_url: "https://example.com/episodes/reading-partner",
    },
    sourceContext: {
      source_type: "xiaoyuzhou_episode",
      canonical_episode_url: "https://www.xiaoyuzhoufm.com/episode/reading-partner",
      trusted_title: "10. 为什么我要和学习伙伴一起读书",
      shownotes_text: "本期主播：\n讲者甲",
    },
  }, {
    artifactsRoot,
    publicBaseUrl: "https://example.com",
    settings: {
      llmModel: "test-hosted-model",
      reasoningEffort: "medium",
    },
    async createWorkingNotesFromTranscript() {
      return {
        working_notes: {
          title: "10. 为什么我要和学习伙伴一起读书",
          summary: [],
          sections: [],
        },
        normalized_transcript: {
          mode: "speaker_turns",
          plainText: "发言人1：hello",
          segments: [],
          speakerRegistry: [],
          dialogueWindows: [],
          stats: { named_speaker_count: 1 },
        },
        stages: [],
      };
    },
    async createBookletDraftFromWorkingNotes() {
      return {
        booklet_draft: {
          title: "10. 为什么我要和学习伙伴一起读书",
          sections: [],
        },
        stages: [],
      };
    },
    async createEpubFromBookletDraft(payload) {
      capturedEpubPayload = payload;
      const fakeEpub = createFakeEpubBlob("hosted-export-source");
      return {
        job_id: "job_hosted_source_contract",
        created_at: "2026-04-17T08:00:00.000Z",
        artifacts: [{ file_name: "job_hosted_source_contract.epub" }],
        blob: fakeEpub.blob,
        stages: [],
      };
    },
  });

  assert.ok(capturedEpubPayload, "expected hosted service to call EPUB generation");
  assert.deepEqual(capturedEpubPayload.sourceImport, {
    sourceTitle: "10. 为什么我要和学习伙伴一起读书",
    canonicalEpisodeUrl: "https://www.xiaoyuzhoufm.com/episode/reading-partner",
    sourceUrl: "https://www.xiaoyuzhoufm.com/episode/reading-partner",
    shownotesText: "本期主播：\n讲者甲",
    sourceType: "xiaoyuzhou_episode",
  });
});

test("createHostedBetaEpubFromTranscript persists a debug snapshot with working docs when debug capture is enabled", async (t) => {
  const artifactsRoot = await fs.mkdtemp(path.join(os.tmpdir(), "pte-hosted-debug-capture-"));
  const debugRunsRoot = path.join(artifactsRoot, "debug-runs");

  t.after(async () => {
    await fs.rm(artifactsRoot, { recursive: true, force: true });
  });

  const fakeEpub = createFakeEpubBlob("hosted-debug-capture");

  await createHostedBetaEpubFromTranscript({
    title: "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作",
    sourceTitle: "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作",
    language: "zh-CN",
    transcriptText: "发言人2：hello\n发言人1：world",
    metadata: {
      episode_url: "https://www.xiaoyuzhoufm.com/episode/winter",
    },
    sourceContext: {
      source_type: "xiaoyuzhou_episode",
      canonical_episode_url: "https://www.xiaoyuzhoufm.com/episode/winter",
      trusted_title: "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作",
      shownotes_text: "本期主播：\n讲者甲\n讲者乙",
    },
  }, {
    artifactsRoot,
    debugRunsRoot,
    debugCaptureEnabled: true,
    publicBaseUrl: "https://example.com",
    settings: {
      llmModel: "test-hosted-model",
      reasoningEffort: "medium",
    },
    async createWorkingNotesFromTranscript({ transcriptText }) {
      return {
        working_notes: {
          title: "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作",
          sections: [
            {
              heading: "section",
              quotes: [{ speaker: "发言人1", text: "world" }],
            },
          ],
        },
        normalized_transcript: {
          mode: "speaker_turns",
          plainText: transcriptText,
          segments: [
            { speaker: "讲者乙", text: "hello" },
            { speaker: "发言人1", text: "world" },
          ],
          speakerRegistry: [
            { speaker_slot: "发言人2", canonical_name: "讲者乙" },
            { speaker_slot: "发言人1", canonical_name: "发言人1" },
          ],
          dialogueWindows: [],
          stats: { named_speaker_count: 1 },
        },
        stages: [{ stage: "notes_test_stub", input: {}, config: {} }],
      };
    },
    async createBookletDraftFromWorkingNotes() {
      return {
        booklet_draft: {
          title: "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作",
          sections: [
            {
              heading: "section",
              quotes: [{ speaker: "发言人1", text: "world" }],
            },
          ],
        },
        stages: [{ stage: "draft_test_stub", input: {}, config: {} }],
      };
    },
    async createEpubFromBookletDraft() {
      return {
        job_id: "job_hosted_debug_123",
        created_at: "2026-04-17T08:40:00.000Z",
        artifacts: [{ file_name: "job_hosted_debug_123.epub" }],
        blob: fakeEpub.blob,
        stages: [{ stage: "epub_test_stub", input: {}, config: {} }],
      };
    },
  });

  const [dateDir] = await fs.readdir(debugRunsRoot);
  const outputDir = path.join(debugRunsRoot, dateDir);
  const [snapshotFile] = await fs.readdir(outputDir);
  const payload = JSON.parse(await fs.readFile(path.join(outputDir, snapshotFile), "utf8"));

  assert.equal(payload.artifact_summary.job_id, "job_hosted_debug_123");
  assert.equal(payload.source_import.sourceTitle, "14. 冬日工作流检查：感谢记录，感谢复盘，感谢协作");
  assert.equal(payload.source_import.shownotesText, "本期主播：\n讲者甲\n讲者乙");
  assert.equal(payload.normalized_transcript.speakerRegistry.length, 2);
  assert.equal(payload.working_notes.sections[0].quotes[0].speaker, "发言人1");
  assert.equal(payload.booklet_draft.sections[0].quotes[0].speaker, "发言人1");
});
