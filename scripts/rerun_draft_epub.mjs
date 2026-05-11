#!/usr/bin/env node

import fs from "fs/promises";
import path from "path";

import { ensureDir, readJson, writeJson } from "./regression-utils.mjs";
import { createEpubFromBookletDraft, finalizeBookletDraftForExport } from "../extension/sidepanel/local-epub.js";

function printUsage() {
  console.log(
    [
      "Usage:",
      "  node scripts/rerun_draft_epub.mjs --root <review-root> <sample> [sample...]",
      "",
      "Expected input:",
      "  <root>/json/<sample>.json should contain working_notes and booklet_draft (or draft).",
      "",
      "Example:",
      "  node scripts/rerun_draft_epub.mjs --root /tmp/pte-regression-latest public:mini-roundtable",
      "",
      "This command only repacks the EPUB from existing JSON output.",
    ].join("\n"),
  );
}

function parseArgs(argv) {
  const result = {
    root: "",
    samples: [],
    language: "zh-CN",
    help: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--root") {
      result.root = argv[index + 1] || "";
      index += 1;
      continue;
    }
    if (arg === "--language") {
      result.language = argv[index + 1] || result.language;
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

function slugifySampleId(sampleId) {
  return String(sampleId || "")
    .replace(/^local:/, "")
    .replace(/^edge:/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "sample";
}

async function rerunSample({ root, sample, language }) {
  const jsonPath = path.join(root, "json", `${slugifySampleId(sample)}.json`);
  const epubPath = path.join(root, "epubs", `${slugifySampleId(sample)}.epub`);
  const payload = await readJson(jsonPath);

  if (!payload.working_notes?.sections?.length) {
    throw new Error(`${sample}: missing working_notes.sections`);
  }

  const bookletDraftSource = payload.booklet_draft || payload.draft;
  if (!bookletDraftSource?.sections?.length) {
    throw new Error(`${sample}: missing booklet_draft.sections`);
  }

  const finalized = finalizeBookletDraftForExport({
    title: payload.title || payload.working_notes?.title || bookletDraftSource.title || "",
    titleCandidates: {
      userTitle: payload.title || "",
      sourceTitle: payload.source_title || payload.title || "",
    },
    workingNotes: payload.working_notes,
    bookletDraft: bookletDraftSource,
    language,
  });

  const epubResult = await createEpubFromBookletDraft({
    bookletDraft: finalized.bookletDraft,
    title: finalized.title,
    language,
    workingNotes: finalized.workingNotes,
    metadata: {
      episode_url: payload.episodeUrl || payload.episode_url || undefined,
    },
  });

  payload.booklet_draft = finalized.bookletDraft;
  payload.working_notes = finalized.workingNotes;
  payload.title = finalized.title;
  payload.generated_at = new Date().toISOString();
  payload.epub = {
    file_name: epubResult.artifacts?.[0]?.file_name || null,
    size_bytes: epubResult.artifacts?.[0]?.size_bytes || null,
    checksum_sha256: epubResult.artifacts?.[0]?.checksum_sha256 || null,
  };

  await writeJson(jsonPath, payload);

  const bytes = Buffer.from(await epubResult.blob.arrayBuffer());
  await fs.writeFile(epubPath, bytes);

  return {
    sample,
    sections: finalized.bookletDraft.sections.length,
    jsonPath,
    epubPath,
    title: finalized.title,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help || !args.root || !args.samples.length) {
    printUsage();
    process.exit(args.help ? 0 : 1);
  }

  const root = path.resolve(args.root);
  await ensureDir(path.join(root, "json"));
  await ensureDir(path.join(root, "epubs"));

  for (const sample of args.samples) {
    const result = await rerunSample({
      root,
      sample,
      language: args.language,
    });
    console.log(`updated ${result.sample} (${result.sections} sections) -> ${result.title}`);
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
