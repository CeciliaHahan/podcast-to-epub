import express from "express";
import { ZodError } from "zod";
import { config } from "./config.js";
import { createBetaRouter } from "./routes/beta.js";
import { toErrorResponse } from "./lib/errors.js";
import { createDownloadsRouter } from "./routes/downloads.js";
import { logHostedEvent } from "./lib/hostedLogger.js";
import { createDebugRouter } from "./routes/debug.js";

export function createApp({
  betaRouter = createBetaRouter(),
  downloadsRouter = createDownloadsRouter(),
  debugRouter = createDebugRouter(),
} = {}) {
  const app = express();
  app.use(express.json({ limit: "2mb" }));

  app.get("/healthz", (_req, res) => {
    res.status(200).json({
      ok: true,
      service: "podcast-to-epub-beta-backend",
      runtime_version: config.runtimeVersion,
      runtime_environment: config.runtimeEnvironment,
      llm_model: config.llmModel,
      llm_reasoning_effort: config.llmReasoningEffort,
      pipeline: "hosted_beta_v2_local_pipeline",
    });
  });

  app.get("/", (_req, res) => {
    res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Podcast to EPUB</title>
</head>
<body>
  <main>
    <h1>Podcast to EPUB</h1>
    <p>Podcast to EPUB is a beta Chrome extension that turns podcast transcripts into structured EPUB files.</p>
    <p><a href="/privacy-policy">Privacy Policy</a> · <a href="/support">Support</a></p>
  </main>
</body>
</html>`);
  });

  app.get("/support", (_req, res) => {
    res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Podcast to EPUB Support</title>
</head>
<body>
  <main>
    <h1>Support</h1>
    <p>For support with the Podcast to EPUB Chrome extension, contact the developer through the Chrome Web Store listing or project support channel.</p>
    <p>This beta tool helps users turn podcast transcripts and optional source information into EPUB files.</p>
    <p><a href="/privacy-policy">Privacy Policy</a></p>
  </main>
</body>
</html>`);
  });

  app.get("/privacy-policy", (_req, res) => {
    res.type("html").send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Podcast to EPUB Privacy Policy</title>
</head>
<body>
  <main>
    <h1>Privacy Policy</h1>
    <p><strong>Date:</strong> 2026-05-10</p>
    <p><strong>Product:</strong> Podcast to EPUB Chrome extension</p>

    <h2>Summary</h2>
    <p>Podcast to EPUB is a beta Chrome extension that helps users turn podcast transcripts into EPUB files from a side panel workflow.</p>
    <p>The extension supports hosted generation and an advanced local/API-key mode. This policy explains what user data is collected, how it is used, where it is stored, and which third parties may process it.</p>

    <h2>User Data We Collect or Process</h2>
    <p>The extension may collect or process the following user data only when a user provides it or runs the generation workflow:</p>
    <ul>
      <li><strong>Transcript and website content:</strong> podcast transcript text pasted into the side panel; optional Xiaoyuzhou episode URLs; imported source title, shownotes, canonical episode URL, and related public episode metadata.</li>
      <li><strong>Generated content:</strong> working notes, draft ebook sections, quotes, dialogue snippets, EPUB metadata, generated EPUB files, and beta debug snapshots created from the user's transcript and source information.</li>
      <li><strong>Workspace and settings data:</strong> title overrides, language choice, pipeline state, local workspace restore data, selected launch mode, backend URL, model settings, and optional local/API-key settings entered by the user.</li>
      <li><strong>Quota and operational data:</strong> a randomly generated device identifier, quota counters, request timestamps, error logs, and service diagnostics needed to provide the hosted beta and troubleshoot failures.</li>
    </ul>

    <h2>How We Collect User Data</h2>
    <ul>
      <li>Users paste transcript text, titles, and optional episode URLs into the extension side panel.</li>
      <li>When the user imports a Xiaoyuzhou source link, the extension may fetch the public episode page at the URL provided by the user to extract source metadata such as title and shownotes.</li>
      <li>When the user runs hosted generation, the extension sends the transcript, source metadata, settings needed for generation, and a device identifier to the hosted backend.</li>
      <li>When beta debug capture is enabled, intermediate generation snapshots may be saved by the hosted backend to diagnose quality issues reported during beta testing.</li>
    </ul>

    <h2>How User Data Is Used</h2>
    <p>User data is used only for the extension's single purpose: turning user-provided podcast transcripts and optional source information into EPUB ebooks.</p>
    <ul>
      <li>Generate working notes, draft ebook content, and EPUB files.</li>
      <li>Restore the user's local workspace between sessions.</li>
      <li>Import optional public source metadata from a user-provided Xiaoyuzhou episode link.</li>
      <li>Apply daily hosted beta quota limits and prevent quota abuse.</li>
      <li>Debug generation failures, quality regressions, and support requests during the beta.</li>
      <li>Maintain service reliability, security, and error diagnostics.</li>
    </ul>
    <p>User data is not used for advertising, profiling, credit scoring, or unrelated analytics.</p>

    <h2>Where User Data Is Stored and Processed</h2>
    <ul>
      <li><strong>User's browser:</strong> workspace data, settings, source metadata, transcript text, generated notes, generated drafts, and local/API-key settings may be stored in Chrome extension local storage on the user's device.</li>
      <li><strong>Hosted backend:</strong> in hosted mode, transcript text, source metadata, generation inputs, generated outputs, debug snapshots, device identifiers, quota counters, and operational logs may be processed by the hosted backend.</li>
      <li><strong>Database and hosting infrastructure:</strong> quota data, device identifiers, operational records, and beta debug data may be stored or processed through the backend's hosting and database providers.</li>
      <li><strong>Model providers:</strong> generation inputs may be sent to the configured AI model provider so the requested ebook content can be generated.</li>
    </ul>

    <h2>Third Parties User Data May Be Shared With</h2>
    <p>User data is shared only as needed to provide the requested extension functionality:</p>
    <ul>
      <li><strong>Hosted backend operator:</strong> receives hosted generation requests from the extension and returns generated EPUB artifacts.</li>
      <li><strong>AI model providers:</strong> receive transcript and generation prompt content when needed to generate notes, drafts, and EPUB content. The hosted beta may use a configured provider such as Google/Gemini-compatible model access through OpenRouter or another configured model gateway. In local/API-key mode, users may choose providers such as OpenRouter or OpenAI-compatible endpoints.</li>
      <li><strong>Hosting and database providers:</strong> may process backend service traffic, quota data, debug snapshots, and operational logs as infrastructure processors.</li>
      <li><strong>Xiaoyuzhou:</strong> when the user imports a Xiaoyuzhou episode URL, the extension or backend may request that public page to retrieve episode metadata.</li>
    </ul>
    <p>The developer does not sell, rent, or transfer user data for advertising, marketing, credit scoring, or any purpose unrelated to the extension's core functionality.</p>

    <h2>Data Retention and Deletion</h2>
    <ul>
      <li>Local workspace data remains in the user's browser until the user clears extension data, resets the workspace, uninstalls the extension, or Chrome removes the data.</li>
      <li>Hosted quota records and operational logs are retained only as needed to run the beta service, enforce quota limits, troubleshoot issues, and maintain security.</li>
      <li>Beta debug snapshots may be retained during the beta so reported bad cases can be diagnosed and fixed.</li>
      <li>Users may request deletion of hosted beta debug data or support-related data by contacting the developer through the support channel.</li>
    </ul>

    <h2>Security</h2>
    <p>The extension and backend use HTTPS for network requests. Access to hosted backend systems is limited to service operation, debugging, and support. Users should only submit transcripts and source information that they have the right to process.</p>

    <h2>Limited Use</h2>
    <p>User data is used only for the extension's disclosed functionality and is not used for unrelated product development, advertising, or sale to third parties.</p>

    <h2>Contact</h2>
    <p>For support or deletion requests, use the Chrome Web Store listing support channel or visit <a href="/support">Support</a>.</p>
  </main>
</body>
</html>`);
  });

  app.use("/beta", betaRouter);
  app.use(downloadsRouter);
  app.use(debugRouter);

  app.use((err, _req, res, _next) => {
    if (err instanceof ZodError) {
      res.status(400).json({
        error: {
          code: "INVALID_INPUT",
          message: err.issues.map((issue) => issue.message).join("; "),
          request_id: "req_validation",
        },
      });
      return;
    }
    logHostedEvent("error", "backend_unhandled_error", {
      error_name: err instanceof Error ? err.name : typeof err,
      error_message: err instanceof Error ? err.message : String(err),
      error_stack: err instanceof Error ? err.stack : undefined,
    });
    const mapped = toErrorResponse(err);
    res.status(mapped.status).json(mapped.body);
  });

  return app;
}
