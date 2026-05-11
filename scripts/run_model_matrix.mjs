#!/usr/bin/env node

import fs from "fs/promises";
import path from "path";

import {
  buildSettings,
  ensureDir,
  loadRegressionSamples,
  readJson,
  slugifySampleId,
  validateEpubBytes,
  writeJson,
} from "./regression-utils.mjs";
import { createBookletDraftFromWorkingNotes, createWorkingNotesFromTranscript } from "../extension/sidepanel/local-pipeline.js";
import { createEpubFromBookletDraft } from "../extension/sidepanel/local-epub.js";
import { buildSourceContextFromImport } from "../extension/sidepanel/source-import.js";

const RELEASE_MATRIX_PATH = new URL("../evals/ebook-quality/release-matrix.json", import.meta.url);

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node scripts/run_model_matrix.mjs --set daily|rc [--out <dir>] [--model <model-id> ...] [--sample <sample-id> ...] [--list]",
      "",
      "Examples:",
      "  node scripts/run_model_matrix.mjs --set daily --list",
      "  OPENROUTER_API_KEY=... node scripts/run_model_matrix.mjs --set daily",
      "  OPENROUTER_API_KEY=... node scripts/run_model_matrix.mjs --set rc --model openai/gpt-5.2",
      "",
      "Artifacts default to:",
      "  backend/.dev-artifacts/quality-runs/<YYYY-MM-DD>/<run-id>/",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const result = {
    set: "",
    out: "",
    models: [],
    samples: [],
    list: false,
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--set") {
      result.set = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--out") {
      result.out = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--model") {
      const value = argv[index + 1];
      if (value) {
        result.models.push(value);
      }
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
    if (arg === "--list") {
      result.list = true;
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

function createUtcStamp() {
  return new Date().toISOString();
}

function createDateStamp() {
  return new Date().toISOString().slice(0, 10);
}

function createRunId() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function resolveModels(matrixModels = [], wantedModelIds = []) {
  if (!wantedModelIds.length) {
    return matrixModels;
  }
  const knownById = new Map((matrixModels || []).map((model) => [model.id, model]));
  return wantedModelIds.map((modelId) => knownById.get(modelId) || {
    id: modelId,
    slug: slugifyModelId(modelId),
    shadow: true,
  });
}

function slugifyModelId(modelId) {
  return String(modelId || "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase();
}

function formatSyntheticTimestamp(index) {
  const totalSeconds = Math.max(0, Number(index || 0) - 1);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function buildTranscriptTextFromNormalizedPayload(payload) {
  const normalized = payload?.normalized_transcript || {};
  const segments = normalized?.segments || [];
  const hasReplayableTurnHeaders = segments.some((segment) => String(segment?.speaker_slot || "").trim());
  if (segments.length && hasReplayableTurnHeaders) {
    return segments
      .map((segment) => {
        const speakerLabel = String(segment?.speaker_slot || segment?.speaker || "").trim();
        const text = String(segment?.text || "").trim();
        const timestamp = String(segment?.timestamp || formatSyntheticTimestamp(segment?.index)).trim();
        if (speakerLabel && text) {
          return `${speakerLabel} ${timestamp}\n${text}`;
        }
        return text || speakerLabel;
      })
      .filter(Boolean)
      .join("\n\n");
  }
  if (String(normalized?.plainText || "").trim()) {
    return String(normalized.plainText);
  }
  return segments
    .map((segment) => {
      const speaker = String(segment?.speaker || segment?.speaker_slot || "").trim();
      const text = String(segment?.text || "").trim();
      if (speaker && text) {
        return `${speaker}\n${text}`;
      }
      return text || speaker;
    })
    .filter(Boolean)
    .join("\n\n");
}

async function resolveMatrixEntries(setName, wantedSampleIds = []) {
  const matrix = await readJson(RELEASE_MATRIX_PATH);
  const rawEntries = matrix.sample_sets?.[setName];
  if (!rawEntries?.length) {
    throw new Error(`Unknown matrix set: ${setName}`);
  }
  const wanted = wantedSampleIds.length ? new Set(wantedSampleIds) : null;
  const manifestSamples = await loadRegressionSamples({
    includeCore: true,
    includeEdge: true,
    sampleIds: rawEntries.filter((entry) => entry.kind === "transcript_manifest").map((entry) => entry.id),
  });
  const manifestById = new Map(manifestSamples.map((sample) => [sample.id, sample]));
  const resolved = [];
  for (const entry of rawEntries) {
    if (wanted && !wanted.has(entry.id)) {
      continue;
    }
    if (entry.kind === "transcript_manifest") {
      const sample = manifestById.get(entry.id);
      if (!sample) {
        throw new Error(`Matrix sample not found in manifests: ${entry.id}`);
      }
      resolved.push({
        id: sample.id,
        title: sample.title,
        language: sample.language || "zh-CN",
        sample_type: entry.sample_type || sample.suite,
        kind: entry.kind,
        transcriptPath: sample.absPath,
      });
      continue;
    }
    if (entry.kind === "normalized_json") {
      const jsonPath = path.resolve(entry.json);
      const payload = await readJson(jsonPath);
      const sourceImportPath = jsonPath.replace(/\.json$/u, ".source-import.json");
      let resolvedSourceImportPath = null;
      let sourceImport = null;
      try {
        sourceImport = await readJson(sourceImportPath);
        resolvedSourceImportPath = sourceImportPath;
      } catch (_error) {
        sourceImport = payload?.sample?.title
          ? {
              sourceTitle: payload.sample.title,
            }
          : null;
      }
      resolved.push({
        id: entry.id || payload?.sample?.id,
        title: payload?.sample?.title || payload?.booklet_draft?.title || "",
        language: payload?.sample?.language || "zh-CN",
        sample_type: entry.sample_type || "canary",
        kind: entry.kind,
        sourceJsonPath: jsonPath,
        sourceImportPath: resolvedSourceImportPath,
        sourceImport,
        transcriptText: buildTranscriptTextFromNormalizedPayload(payload),
      });
      continue;
    }
    throw new Error(`Unsupported matrix sample kind: ${entry.kind}`);
  }
  return { matrix, samples: resolved };
}

async function readTranscriptForEntry(entry) {
  if (entry.kind === "normalized_json") {
    return entry.transcriptText;
  }
  return fs.readFile(entry.transcriptPath, "utf8");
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

async function runMatrixSample({ sample, settings, rootDir, modelId }) {
  const transcriptText = await readTranscriptForEntry(sample);
  const sourceContext = sample.sourceImport ? buildSourceContextFromImport(sample.sourceImport) : null;
  const notesResult = await createWorkingNotesFromTranscript({
    settings,
    title: sample.title,
    language: sample.language || "zh-CN",
    transcriptText,
    sourceContext,
    metadata: { sample_id: sample.id, model_id: modelId },
  });
  const draftResult = await createBookletDraftFromWorkingNotes({
    settings,
    title: sample.title,
    language: sample.language || "zh-CN",
    workingNotes: notesResult.working_notes,
    normalizedTranscript: notesResult.normalized_transcript,
    metadata: { sample_id: sample.id, model_id: modelId },
  });
  const epubResult = await createEpubFromBookletDraft({
    title: sample.title,
    language: sample.language || "zh-CN",
    sourceImport: sample.sourceImport || null,
    workingNotes: notesResult.working_notes,
    bookletDraft: draftResult.booklet_draft,
    normalizedTranscript: notesResult.normalized_transcript,
    metadata: { sample_id: sample.id, model_id: modelId },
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
      sample_type: sample.sample_type,
      kind: sample.kind,
      source_json: sample.sourceJsonPath || null,
      source_import_json: sample.sourceImportPath || null,
      source_file: sample.transcriptPath || null,
    },
    run: {
      generated_at: createUtcStamp(),
      model_id: modelId,
    },
    normalized_transcript: notesResult.normalized_transcript,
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
  return { payload, paths };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.set) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  const { matrix, samples } = await resolveMatrixEntries(args.set, args.samples);
  const models = resolveModels(matrix.models || [], args.models);
  if (!samples.length) {
    throw new Error("No matrix samples selected.");
  }
  if (!models.length) {
    throw new Error("No models selected.");
  }

  const runId = createRunId();
  const dateStamp = createDateStamp();
  const rootDir = path.resolve(args.out || path.join("backend/.dev-artifacts/quality-runs", dateStamp, runId));

  const resolvedPlan = {
    set: args.set,
    root_dir: rootDir,
    models: models.map((model) => model.id),
    samples: samples.map((sample) => ({
      id: sample.id,
      title: sample.title,
      kind: sample.kind,
      sample_type: sample.sample_type,
      source_json: sample.sourceJsonPath || null,
      source_import_json: sample.sourceImportPath || null,
      source_file: sample.transcriptPath || null,
    })),
  };

  if (args.list) {
    console.log(JSON.stringify(resolvedPlan, null, 2));
    return;
  }

  await ensureDir(rootDir);
  const summary = {
    generated_at: createUtcStamp(),
    run_id: runId,
    set: args.set,
    root_dir: rootDir,
    models: [],
  };

  for (const model of models) {
    const modelSlug = model.slug || slugifyModelId(model.id);
    const modelRoot = path.join(rootDir, modelSlug);
    await ensureDir(modelRoot);
    const settings = await buildSettings({ llmModel: model.id });
    const modelSummary = {
      model_id: model.id,
      model_slug: modelSlug,
      passed: 0,
      failed: 0,
      samples: [],
    };

    for (const sample of samples) {
      try {
        const result = await runMatrixSample({
          sample,
          settings,
          rootDir: modelRoot,
          modelId: model.id,
        });
        modelSummary.passed += 1;
        modelSummary.samples.push({
          id: sample.id,
          status: "pass",
          output: result.paths,
        });
        console.log(`ok ${model.id} :: ${sample.id}`);
      } catch (error) {
        modelSummary.failed += 1;
        modelSummary.samples.push({
          id: sample.id,
          status: "failed",
          error: error instanceof Error ? error.message : String(error),
        });
        console.error(`fail ${model.id} :: ${sample.id}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }

    modelSummary.ok = modelSummary.failed === 0;
    await writeJson(path.join(modelRoot, "matrix-model-summary.json"), modelSummary);
    summary.models.push(modelSummary);
  }

  summary.ok = summary.models.every((model) => model.ok);
  await writeJson(path.join(rootDir, "matrix-summary.json"), summary);
  console.log(`summary written to ${path.join(rootDir, "matrix-summary.json")}`);
  if (!summary.ok) {
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack || error.message : String(error));
  process.exit(1);
});
