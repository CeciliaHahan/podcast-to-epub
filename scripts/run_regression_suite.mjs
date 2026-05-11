#!/usr/bin/env node

import fs from "fs/promises";
import path from "path";

import {
  buildSettings,
  ensureDir,
  loadRegressionSamples,
  slugifySampleId,
  validateEpubBytes,
  writeJson,
} from "./regression-utils.mjs";
import { createBookletDraftFromWorkingNotes, createWorkingNotesFromTranscript, normalizeTranscriptInput } from "../extension/sidepanel/local-pipeline.js";
import { createEpubFromBookletDraft } from "../extension/sidepanel/local-epub.js";

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node scripts/run_regression_suite.mjs --out <dir> [--suite core|edge|preflight|all] [--sample <id> ...]",
      "",
      "Examples:",
      "  OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest",
      "  OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --suite core",
      "  node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --suite preflight",
      "  OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --sample public:mini-roundtable",
      "",
      "Environment variables:",
      "  OPENROUTER_API_KEY or LLM_API_KEY",
      "  Optional overrides: PTE_LLM_BASE_URL, PTE_LLM_MODEL, PTE_REASONING_EFFORT",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const result = {
    out: "",
    suite: "all",
    samples: [],
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--out") {
      result.out = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--suite") {
      result.suite = argv[index + 1] || result.suite;
      index += 1;
      continue;
    }
    if (arg === "--sample") {
      const value = argv[index + 1];
      if (value) {
        result.samples.push(value);
      }
      index += 1;
      continue;
    }
    if (arg === "--help" || arg === "-h") {
      result.help = true;
      continue;
    }
    result.samples.push(arg);
  }

  return result;
}

function normalizeSuiteName(value) {
  const normalized = String(value || "all").trim().toLowerCase();
  if (normalized === "core" || normalized === "edge" || normalized === "preflight" || normalized === "all") {
    return normalized;
  }
  return "all";
}

function getRunId() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function createUtcStamp() {
  return new Date().toISOString();
}

function getTextPreview(text, maxLength = 240) {
  return String(text || "").replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function isMetadataOnlyTranscript(text) {
  const normalized = String(text || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ");
  const tokens = normalized.split(/\s+/).filter(Boolean);
  if (!tokens.length) {
    return true;
  }

  const allowedNoise = new Set([
    "keywords",
    "keyword",
    "transcript",
    "transcripts",
    "date",
    "source",
    "speaker",
    "speakers",
    "title",
    "meta",
    "metadata",
    "am",
    "pm",
  ]);

  const significantTokens = tokens.filter((token) => {
    if (allowedNoise.has(token)) {
      return false;
    }
    if (/^\d+$/.test(token)) {
      return false;
    }
    if (/^\d{4}$/.test(token)) {
      return false;
    }
    return true;
  });

  return significantTokens.length === 0;
}

function resolveExpectedOutcome(sample) {
  return String(sample.expect || sample.expected || "pass").toLowerCase();
}

function filterSelectedSamples(samples, suite) {
  if (suite !== "preflight") {
    return samples;
  }
  return samples.filter((sample) => resolveExpectedOutcome(sample) === "fail");
}

async function readTranscript(sample) {
  return fs.readFile(sample.absPath, "utf8");
}

async function writeSampleOutputs(rootDir, sampleId, payload, epubBlob) {
  const slug = slugifySampleId(sampleId);
  const jsonDir = path.join(rootDir, "json");
  const epubDir = path.join(rootDir, "epubs");

  await ensureDir(jsonDir);
  await ensureDir(epubDir);

  const jsonPath = path.join(jsonDir, `${slug}.json`);
  const epubPath = path.join(epubDir, `${slug}.epub`);

  await writeJson(jsonPath, payload);
  await fs.writeFile(epubPath, Buffer.from(await epubBlob.arrayBuffer()));

  return { jsonPath, epubPath };
}

async function runPassSample({ sample, settings, rootDir }) {
  const transcriptText = await readTranscript(sample);
  const normalizedTranscript = normalizeTranscriptInput(transcriptText, sample.title);
  if (!normalizedTranscript.plainText.trim()) {
    throw new Error(`${sample.id}: transcript normalized to empty text`);
  }
  if (sample.expected_mode && normalizedTranscript.mode !== sample.expected_mode) {
    throw new Error(`${sample.id}: expected normalization mode ${sample.expected_mode}, got ${normalizedTranscript.mode}`);
  }
  if (sample.min_named_speakers && normalizedTranscript.stats.named_speaker_count < sample.min_named_speakers) {
    throw new Error(
      `${sample.id}: expected at least ${sample.min_named_speakers} named speakers, got ${normalizedTranscript.stats.named_speaker_count}`,
    );
  }

  const notesResult = await createWorkingNotesFromTranscript({
    settings,
    title: sample.title,
    language: sample.language || "zh-CN",
    transcriptText,
    metadata: { sample_id: sample.id },
  });

  const draftResult = await createBookletDraftFromWorkingNotes({
    settings,
    title: sample.title,
    language: sample.language || "zh-CN",
    workingNotes: notesResult.working_notes,
    normalizedTranscript: notesResult.normalized_transcript,
    metadata: { sample_id: sample.id },
  });

  const epubResult = await createEpubFromBookletDraft({
    title: sample.title,
    language: sample.language || "zh-CN",
    workingNotes: notesResult.working_notes,
    bookletDraft: draftResult.booklet_draft,
    metadata: { sample_id: sample.id },
  });

  const epubBytes = new Uint8Array(await epubResult.blob.arrayBuffer());
  const epubValidation = validateEpubBytes(epubBytes);
  if (!epubValidation.ok) {
    throw new Error(`${sample.id}: invalid EPUB: ${epubValidation.issues.join("; ")}`);
  }

  const payload = {
    sample: {
      id: sample.id,
      title: sample.title,
      language: sample.language || "zh-CN",
      suite: sample.suite,
      file: sample.file,
      source_preview: getTextPreview(transcriptText),
      expected_outcome: resolveExpectedOutcome(sample),
    },
    generated_at: createUtcStamp(),
    normalized_transcript: normalizedTranscript,
    working_notes: notesResult.working_notes,
    booklet_draft: draftResult.booklet_draft,
    epub: {
      job_id: epubResult.job_id,
      created_at: epubResult.created_at,
      file_name: epubResult.artifacts?.[0]?.file_name || null,
      size_bytes: epubResult.artifacts?.[0]?.size_bytes || null,
      checksum_sha256: epubResult.artifacts?.[0]?.checksum_sha256 || null,
      validation: epubValidation,
    },
    stages: {
      notes: notesResult.stages || [],
      draft: draftResult.stages || [],
      epub: epubResult.stages || [],
    },
  };

  const paths = await writeSampleOutputs(rootDir, sample.id, payload, epubResult.blob);

  return {
    sample,
    status: "pass",
    paths,
    payload,
  };
}

async function runExpectedFailureSample({ sample }) {
  const transcriptText = await readTranscript(sample);
  const normalizedTranscript = normalizeTranscriptInput(transcriptText, sample.title);

  if (normalizedTranscript.plainText.trim() && !isMetadataOnlyTranscript(transcriptText)) {
    throw new Error(`${sample.id}: expected an empty or unusable transcript, but normalization still produced content`);
  }

  return {
    sample,
    status: "expected-failure",
    payload: {
      sample: {
        id: sample.id,
        title: sample.title,
        language: sample.language || "zh-CN",
        suite: sample.suite,
        file: sample.file,
        expected_outcome: resolveExpectedOutcome(sample),
      },
      generated_at: createUtcStamp(),
      normalized_transcript: normalizedTranscript,
      failure: {
        reason: "Transcript was empty or metadata-only and was rejected before LLM generation.",
      },
    },
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.out) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  const suite = normalizeSuiteName(args.suite);
  const includeCore = suite === "core" || suite === "all";
  const includeEdge = suite === "edge" || suite === "preflight" || suite === "all";
  const selectedSamples = await loadRegressionSamples({
    includeCore,
    includeEdge,
    sampleIds: args.samples,
  });
  const samples = filterSelectedSamples(selectedSamples, suite);

  if (!samples.length) {
    throw new Error("No samples selected.");
  }

  const rootDir = path.resolve(args.out);
  await ensureDir(rootDir);
  await ensureDir(path.join(rootDir, "json"));
  await ensureDir(path.join(rootDir, "epubs"));

  const needsSettings = samples.some((sample) => resolveExpectedOutcome(sample) !== "fail");
  const settings = needsSettings ? await buildSettings() : null;

  const summary = {
    generated_at: createUtcStamp(),
    run_id: getRunId(),
    suite,
    sample_count: samples.length,
    passed: 0,
    expected_failures: 0,
    failed: 0,
    samples: [],
  };

  for (const sample of samples) {
    const expectedOutcome = resolveExpectedOutcome(sample);
    try {
      const result =
        expectedOutcome === "fail"
          ? await runExpectedFailureSample({ sample })
          : await runPassSample({ sample, settings, rootDir });
      summary.samples.push({
        id: sample.id,
        suite: sample.suite,
        expected_outcome: expectedOutcome,
        status: result.status,
        output: result.paths || null,
      });
      if (result.status === "expected-failure") {
        summary.expected_failures += 1;
      } else {
        summary.passed += 1;
      }
      console.log(`ok ${sample.id} (${result.status})`);
    } catch (error) {
      summary.failed += 1;
      summary.samples.push({
        id: sample.id,
        suite: sample.suite,
        expected_outcome: expectedOutcome,
        status: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
      console.error(`fail ${sample.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  summary.ok = summary.failed === 0;
  const summaryPath = path.join(rootDir, "regression-summary.json");
  await writeJson(summaryPath, summary);

  console.log(`summary written to ${summaryPath}`);

  if (!summary.ok) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
