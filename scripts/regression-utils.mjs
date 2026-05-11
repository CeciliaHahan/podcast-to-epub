import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";

import { DEFAULT_LLM_SETTINGS } from "../extension/sidepanel/local-pipeline.js";

const CORE_MANIFEST_PATH = new URL("../tasks/transcript-samples/manifest.json", import.meta.url);
const EDGE_MANIFEST_PATH = new URL("../tasks/transcript-samples/edge-cases/manifest.json", import.meta.url);
const CONFIG_LOCAL_PATH = new URL("../extension/sidepanel/config.local.js", import.meta.url);

export async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

export async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

export async function ensureDir(dirPath) {
  await fs.mkdir(dirPath, { recursive: true });
}

export function slugifySampleId(sampleId) {
  return String(sampleId || "")
    .replace(/^local:/, "")
    .replace(/^edge:/, "")
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .toLowerCase() || "sample";
}

export async function loadApiKey() {
  const envApiKey = process.env.OPENROUTER_API_KEY || process.env.LLM_API_KEY || "";
  if (String(envApiKey || "").trim()) {
    return String(envApiKey).trim();
  }

  try {
    const localConfig = await import(CONFIG_LOCAL_PATH.href);
    const localApiKey = String(localConfig.LOCAL_API_KEY || "").trim();
    if (localApiKey) {
      return localApiKey;
    }
  } catch (_error) {
    // config.local.js is optional for local-only usage.
  }

  return "";
}

export async function buildSettings(overrides = {}) {
  const llmApiKey = await loadApiKey();
  if (!llmApiKey) {
    throw new Error(
      "Missing API key. Set OPENROUTER_API_KEY / LLM_API_KEY, or add extension/sidepanel/config.local.js with LOCAL_API_KEY.",
    );
  }

  return {
    ...DEFAULT_LLM_SETTINGS,
    llmApiKey,
    llmBaseUrl: String(overrides.llmBaseUrl || process.env.PTE_LLM_BASE_URL || DEFAULT_LLM_SETTINGS.llmBaseUrl).trim().replace(/\/$/, ""),
    llmModel: String(overrides.llmModel || process.env.PTE_LLM_MODEL || DEFAULT_LLM_SETTINGS.llmModel).trim(),
    reasoningEffort: String(overrides.reasoningEffort || process.env.PTE_REASONING_EFFORT || DEFAULT_LLM_SETTINGS.reasoningEffort).trim(),
    temperature: overrides.temperature,
  };
}

async function loadManifest(manifestUrl, suiteName) {
  const manifest = await readJson(manifestUrl);
  const baseDir = path.dirname(fileURLToPath(manifestUrl));
  return (manifest.samples || []).map((sample) => ({
    ...sample,
    suite: suiteName,
    absPath: path.join(baseDir, sample.file),
  }));
}

export async function loadRegressionSamples({ includeCore = true, includeEdge = true, sampleIds = [] } = {}) {
  const suites = [];
  if (includeCore) {
    suites.push(...(await loadManifest(CORE_MANIFEST_PATH, "core")));
  }
  if (includeEdge) {
    suites.push(...(await loadManifest(EDGE_MANIFEST_PATH, "edge")));
  }
  if (!sampleIds.length) {
    return suites;
  }
  const wanted = new Set(sampleIds.map((item) => String(item)));
  return suites.filter((sample) => wanted.has(sample.id));
}

export function parseEocd(bytes) {
  for (let offset = bytes.length - 22; offset >= 0; offset -= 1) {
    if (
      bytes[offset] === 0x50 &&
      bytes[offset + 1] === 0x4b &&
      bytes[offset + 2] === 0x05 &&
      bytes[offset + 3] === 0x06
    ) {
      return offset;
    }
  }
  return -1;
}

function readUint16(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32(bytes, offset) {
  return (
    bytes[offset] |
    (bytes[offset + 1] << 8) |
    (bytes[offset + 2] << 16) |
    (bytes[offset + 3] << 24)
  ) >>> 0;
}

export function validateEpubBytes(bytes) {
  const issues = [];
  const names = [];

  if (bytes.length < 22) {
    return {
      ok: false,
      issues: ["EPUB file is too small to be a valid ZIP archive."],
      entries: [],
    };
  }

  if (readUint32(bytes, 0) !== 0x04034b50) {
    issues.push("EPUB does not start with a ZIP local file header.");
  }

  const mimetypeNameLength = readUint16(bytes, 26);
  const mimetypeExtraLength = readUint16(bytes, 28);
  const mimetypeName = new TextDecoder().decode(bytes.slice(30, 30 + mimetypeNameLength));
  const mimetypeStart = 30 + mimetypeNameLength + mimetypeExtraLength;
  const mimetypeData = new TextDecoder().decode(bytes.slice(mimetypeStart, mimetypeStart + 20));

  if (mimetypeName !== "mimetype") {
    issues.push("First EPUB entry is not mimetype.");
  }
  if (mimetypeData !== "application/epub+zip") {
    issues.push("EPUB mimetype payload is incorrect.");
  }

  const eocdOffset = parseEocd(bytes);
  if (eocdOffset === -1) {
    return {
      ok: false,
      issues: [...issues, "Could not find ZIP end-of-central-directory record."],
      entries: [],
    };
  }

  const entryCount = readUint16(bytes, eocdOffset + 10);
  const centralDirOffset = readUint32(bytes, eocdOffset + 16);
  let cursor = centralDirOffset;

  for (let index = 0; index < entryCount; index += 1) {
    if (readUint32(bytes, cursor) !== 0x02014b50) {
      issues.push(`Central directory entry ${index + 1} has an invalid signature.`);
      break;
    }
    const compressionMethod = readUint16(bytes, cursor + 10);
    const fileNameLength = readUint16(bytes, cursor + 28);
    const extraLength = readUint16(bytes, cursor + 30);
    const commentLength = readUint16(bytes, cursor + 32);
    const fileName = new TextDecoder().decode(bytes.slice(cursor + 46, cursor + 46 + fileNameLength));
    names.push(fileName);
    if (compressionMethod !== 0) {
      issues.push(`Entry ${fileName} is compressed; this EPUB runner expects stored ZIP entries.`);
    }
    cursor += 46 + fileNameLength + extraLength + commentLength;
  }

  const requiredEntries = [
    "mimetype",
    "META-INF/container.xml",
    "OEBPS/content.opf",
    "OEBPS/nav.xhtml",
    "OEBPS/toc.ncx",
    "OEBPS/styles.css",
    "OEBPS/intro.xhtml",
  ];

  for (const required of requiredEntries) {
    if (!names.includes(required)) {
      issues.push(`Missing EPUB entry: ${required}`);
    }
  }

  return {
    ok: issues.length === 0,
    issues,
    entries: names,
  };
}
