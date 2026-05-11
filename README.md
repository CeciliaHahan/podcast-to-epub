# Podcast to EPUB

A Chrome extension that turns Chinese podcast transcripts into structured EPUB ebooks.

This repository is a fresh public-history export. It keeps the product code, public-facing docs, deterministic guards, and synthetic sample transcripts. It intentionally omits private transcript samples, internal eval archives, screenshots, local artifacts, bundled fonts, template EPUB files, and the original private repository history.

The current product shape is transcript-first: paste a transcript, optionally add a Xiaoyuzhou episode URL for source enrichment, click "生成 EPUB", download an EPUB.

There are now two launch modes in the repo:

- `local`: the extension calls OpenRouter/OpenAI directly with the user's own API key
- `hosted_beta`: the extension calls the repo's backend, and the backend holds the provider key

Current product boundary:

- transcript-first sidepanel workflow
- optional Xiaoyuzhou URL enrichment for title and source context
- EPUB-only
- extension-first UX
- the simplest public path today is `local` with a user-provided API key
- `hosted_beta` code exists in the repo, while the public default is the local user-key path

Important distinction:

- the logical pipeline is the same in both launch modes
- but the execution location is different:
  - `local`: the extension runs normalization, LLM calls, and EPUB build locally
  - `hosted_beta`: the extension calls the backend, and the backend runs the same pipeline server-side

---

## How It Works

```mermaid
flowchart LR
  A[Paste transcript] --> B[Transcript Normalization]
  U["Optional Xiaoyuzhou URL"] --> I[Source Import]
  I --> C[Source Context]
  B --> D["LLM call 1: Working Notes"]
  C --> D
  D --> E["LLM call 2: Booklet Draft"]
  E --> F[EPUB Builder]
  F --> G["Download .epub"]
```

There are four core generation stages, plus one optional source-import step that can happen beforehand:

1. **Optional Source Import** (deterministic, no LLM) — fetches and parses a Xiaoyuzhou episode page into source title, shownotes, and source metadata
2. **Transcript Normalization** (deterministic, no LLM) — parses raw text into structured segments with speaker labels and timestamps
3. **Working Notes** (LLM call, temp=0.2) — compresses transcript into claims, evidence, sparks, and selected `dialogue_windows` per section while using optional source context for framing
4. **Booklet Draft** (LLM call, temp=0.3) — turns working notes into a readable, archivable material while selecting final dialogue by `window_id`, not by rewriting free-form dialogue text
5. **EPUB export** — builds a valid EPUB 3 file from the finalized booklet draft

Execution location by launch mode:

- `local`: source import and all four generation stages run inside the extension
- `hosted_beta`: the backend runs the same four stages and returns a downloadable artifact

The user can inspect the normalized transcript before generation starts ("检查 Transcript"), and review Working Notes and Draft via slide-out modals after each step.

---

## Pipeline Detail

```mermaid
sequenceDiagram
  participant U as User
  participant S as Side Panel
  participant X as Xiaoyuzhou Page
  participant N as Normalizer
  participant L as LLM (OpenRouter)
  participant E as EPUB Builder

  U->>S: Paste transcript
  U->>S: Optional Xiaoyuzhou URL
  S->>X: Fetch source page
  X-->>S: Source title + shownotes + audio URL

  S->>N: Normalize raw transcript
  N-->>S: NormalizedTranscript (segments, speakerRegistry, dialogueWindows, stats)

  S->>L: Working Notes prompt (normalized segments + optional source context, temp=0.2)
  L-->>S: JSON {title, summary[], sections[]}

  S->>L: Draft prompt (working notes + dialogue window refs, temp=0.3)
  L-->>S: JSON {title, sections[{id, heading, intro, claims, why, quotes, dialogue_window_ids}]}

  S->>E: Build EPUB from booklet draft
  E-->>S: EPUB blob
  S-->>U: Download link
```

For `hosted_beta`, the same logical steps run on the backend instead of in the browser. The public branch keeps the code path, but does not include private deployment notes or operator artifacts.

## State Machine

```mermaid
stateDiagram-v2
  [*] --> Editing

  Editing --> ImportingSource: import Xiaoyuzhou URL
  ImportingSource --> Editing: imported / failed
  Editing --> Inspecting: click "检查 Transcript"
  Inspecting --> Editing: close / edit

  Editing --> GeneratingNotes: click "生成 EPUB"
  GeneratingNotes --> GeneratingDraft: notes succeeded
  GeneratingNotes --> Error: failed

  GeneratingDraft --> ExportingEPUB: draft succeeded
  GeneratingDraft --> Error: failed

  ExportingEPUB --> Completed: EPUB ready
  ExportingEPUB --> Error: failed

  Error --> Editing: return
  Completed --> Editing: return
```

For the current docs, start with [docs/README.md](docs/README.md).

If a historical doc or old screenshot disagrees with the current flow, trust:

1. [docs/ir-and-prompt-spec.md](docs/ir-and-prompt-spec.md)
2. [docs/architecture.md](docs/architecture.md)
3. the actual implementation in [local-pipeline.js](extension/sidepanel/local-pipeline.js), [prompts.js](extension/sidepanel/prompts.js), [local-epub.js](extension/sidepanel/local-epub.js), [sidepanel.js](extension/sidepanel/sidepanel.js), and [source-import.js](extension/sidepanel/source-import.js)

Terms like `Outline` or `book outline` are archive-only language now. They do not describe the current pipeline.

## Quick Start

1. Load `extension/` as an unpacked Chrome extension
2. Click the extension icon → opens the sidepanel
3. Open Settings and keep the launch mode on `local`
4. Set the LLM Base URL/model and enter your API key
5. Paste a Chinese podcast transcript
6. Optional: paste a Xiaoyuzhou episode URL to import source title and shownotes
7. (Optional) Click "检查 Transcript" to inspect normalization
8. Click "生成 EPUB" — all steps run automatically
9. Download the EPUB when it's ready

Release note for the current public beta:

- the public extension still defaults to the user-key local path
- hosted rollout is separate from the main public extension path

If you want the current IR and prompt boundary, see [docs/ir-and-prompt-spec.md](docs/ir-and-prompt-spec.md).
If you want the system-level architecture, see [docs/architecture.md](docs/architecture.md).
If you want the regression workflow, see [docs/regression-workflow.md](docs/regression-workflow.md).

## Public Sample Data

The repository includes only synthetic transcript fixtures:

- `tasks/transcript-samples/mini-roundtable.txt`
- `tasks/transcript-samples/edge-cases/*.txt`

Use your own transcript locally when testing real podcast material. Do not commit private transcripts, generated EPUBs, local screenshots, API keys, or provider responses.

---
