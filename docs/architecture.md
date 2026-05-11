# Architecture Notes

Scope: implementation details for the current `popup path selection -> transcript-first or transcript-missing sidepanel -> normalized transcript -> working notes -> booklet draft -> EPUB` pipeline across extension and hosted beta backend

Read this together with [IR and Prompt Spec](ir-and-prompt-spec.md).

## Architecture

```mermaid
flowchart TD
  subgraph EXT["Chrome Extension"]
    direction TB
    POPUP["popup/ — path selector"]
    SP["sidepanel/ — main UI"]
    SI["source-import.js — Xiaoyuzhou import + source context"]
    LP["local-pipeline.js — LLM orchestration"]
    LE["local-epub.js — EPUB builder"]

    POPUP --> SP
    SP --> SI
    SP --> LP
    SP --> LE
  end

  subgraph BE["Hosted Beta Backend"]
    APP["src/app.js — Express app"]
    BETA["routes/beta.js — quota + generation endpoints"]
    DL["routes/downloads.js — artifact downloads"]
    HP["services/hostedBetaPipeline.js — reuse shared pipeline boundary"]

    APP --> BETA
    APP --> DL
    BETA --> HP
  end

  subgraph SH["Shared Runtime-Neutral Boundary"]
    SR["shared/pipeline/runtime-neutral.js — shared generation entrypoints"]
  end

  subgraph LLM["External LLM"]
    OR["OpenRouter / OpenAI"]
  end

  subgraph SRC["Optional Source Import"]
    XY["Xiaoyuzhou episode page"]
  end

  SP --> SR
  HP --> SR
  SR --> LP
  SR --> LE
  SI --> XY
  SI --> SP
  LP -->|"local mode: user's own API key"| OR
  SP -->|"hosted beta mode"| BE
  HP -->|"backend-held API key"| OR
  OR -->|"JSON response"| LP
  OR -->|"JSON response"| HP
  LE -->|"blob: URL"| SP

  style EXT fill:#e8f5e9,stroke:#2e7d32
  style BE fill:#fff3e0,stroke:#ef6c00
  style LLM fill:#e3f2fd,stroke:#1565c0
```

### Files

| File | Role |
| --- | --- |
| `manifest.json` | Chrome MV3 manifest. Permissions: `sidePanel`, `storage`, `unlimitedStorage`, `permissions`. Optional host access is requested at runtime for source import. |
| `popup/popup.js` | Popup path selector. Stores a pending entry mode, then opens the sidepanel. |
| `sidepanel/sidepanel.js` | UI controller: transcript-first form state, source import orchestration, history, modals. |
| `sidepanel/source-import.js` | Xiaoyuzhou URL normalization, HTML parsing, imported-source normalization, source-context serialization. |
| `sidepanel/local-pipeline.js` | Transcript normalization plus 2 LLM calls. Prompt building, JSON parsing, schema validation. |
| `sidepanel/local-epub.js` | In-browser EPUB 3 builder. Hand-written ZIP, SHA-256 checksum, CJK font support. |
| `shared/pipeline/runtime-neutral.js` | Shared generation boundary imported by both extension and backend. |
| `sidepanel/prompts.js` | Chinese system and user prompts for Working Notes and Draft. |
| `backend/src/routes/beta.js` | Hosted beta bootstrap + generation endpoints with daily quota checks. |
| `backend/src/services/hostedBetaPipeline.js` | Server-side wrapper that reuses the shared runtime-neutral pipeline and persists EPUB files. |
| `backend/src/routes/downloads.js` | Download endpoint for generated EPUB artifacts. |

## Data Model

```mermaid
flowchart LR
  T["Raw Transcript<br/>(max 80k chars)"]
  SI["ImportedSource<br/>{sourceTitle, shownotesText, canonicalEpisodeUrl, audioUrl}"]
  SC["SourceContext<br/>{trustedTitle, shownotesText, canonicalEpisodeUrl}"]
  NT["NormalizedTranscript<br/>{segments[], speakerRegistry[], dialogueWindows[], stats}"]
  WN["WorkingNotes<br/>{summary[], sections[]}"]
  BD["BookletDraft<br/>{sections[{claims, why, quotes, dialogue_window_ids}]}"]
  EP["EPUB file"]

  SI -->|"clean + truncate"| SC
  T -->|"local parse"| NT
  NT -->|"LLM call 1"| WN
  SC -->|"optional framing input"| WN
  WN -->|"LLM call 2"| BD
  BD -->|"local build"| EP
```

### Schemas

```text
NormalizedTranscript
├── mode: "speaker_turns" | "paragraphs"
├── plainText: string
├── segments[]
│   ├── index: number
│   ├── speaker?: string
│   ├── speaker_slot?: string
│   ├── timestamp?: string
│   └── text: string
├── speakerRegistry[]
│   ├── speaker_slot: string
│   ├── canonical_name: string
│   ├── aliases: string[]
│   ├── evidence: {title_hits, speaker_label_hits, transcript_text_hits, turn_count}
│   └── confidence: number
├── dialogueWindows[]
│   ├── window_id: string
│   ├── speaker_slots: string[]
│   ├── segment_range: [number, number]
│   └── cleaned_turns: [{speaker_slot, speaker, text}]
└── stats
    ├── raw_chars / normalized_chars
    ├── segment_count
    ├── named_speaker_count
    ├── timestamped_segment_count
    └── dialogue_window_count

ImportedSource
├── sourceType: "xiaoyuzhou_episode"
├── sourceUrl: string
├── canonicalEpisodeUrl: string
├── sourceTitle: string
├── shownotesText: string
├── audioUrl: string
└── importedAt: string

SourceContext
├── sourceType: "xiaoyuzhou_episode"
├── canonicalEpisodeUrl: string
├── trustedTitle: string
└── shownotesText: string

WorkingNotes
├── title: string
├── summary: string[]
└── sections[]
    ├── heading: string
    ├── gist: string
    ├── claims: string[]
    ├── evidence: [{speaker, text}]
    ├── dialogue_windows: [{window_id, why, turns[]}]
    ├── dialogue: [{speaker, text}]
    └── sparks: [{speaker, text}]

BookletDraft
├── title: string
└── sections[]
    ├── id: string
    ├── heading: string
    ├── intro: string
    ├── conceptNote?: string
    ├── claims: string[]
    ├── why: string[]
    ├── butAlso?: string[]
    ├── quotes: [{speaker, text}]
    ├── dialogue_window_ids?: string[]
    └── dialogue: [{speaker, text}]

EPUB Artifact
├── download_url: string (blob: URL)
└── checksum_sha256: string
```

## LLM Integration

| Parameter | Value |
| --- | --- |
| Provider | OpenRouter or OpenAI official API, either directly from the extension or via hosted beta backend |
| Default model | `google/gemini-3-flash-preview` |
| Protocol | OpenAI Chat Completions API |
| Response format | `{ type: "json_object" }` |
| Temperature | 0.2 (notes), 0.3 (draft) |
| Timeout | 90 seconds per call |
| Input cap | 80,000 characters |

JSON extraction uses a hand-written brace-matching parser (`extractFirstJsonObject`) that handles markdown fences. All LLM failures throw explicit errors, with no silent fallbacks.

Source import is deterministic and non-LLM:

- the extension normalizes a user-provided Xiaoyuzhou episode URL
- it requests host permission when needed
- it fetches and parses the public episode page into `ImportedSource`
- it converts that into `SourceContext` for the working-notes stage only
- draft generation does not consume raw shownotes directly in this milestone

## Repo Map

```text
.
├── extension/                    # Chrome extension (the product)
│   ├── manifest.json
│   ├── popup/                    # Entry selector (opens sidepanel with entry mode)
│   └── sidepanel/
│       ├── sidepanel.html/js/css # Main UI
│       ├── local-pipeline.js     # Normalization + 2 LLM calls
│       ├── local-epub.js         # In-browser EPUB builder
│       └── prompts.js            # Chinese LLM prompts
├── shared/
│   └── pipeline/
│       └── runtime-neutral.js    # Shared pipeline entrypoints for extension + backend
├── backend/                      # Hosted beta backend
│   └── src/
│       ├── routes/               # Bootstrap, generation, downloads
│       └── services/             # Hosted pipeline wrapper
├── docs/                         # Architecture + test docs
├── tasks/transcript-samples/     # Test transcript fixtures
└── assets/
    ├── fonts/                    # CJK font for EPUB
    └── templates/                # EPUB template assets
```

## Design Decisions

1. `One sidepanel, multiple entry modes.` The popup can send users into either a transcript-ready or transcript-missing path, but both converge on the same sidepanel workspace.
2. `Dual launch modes.` The repo supports both direct local mode and hosted beta mode, but both reuse the same normalization, prompt, and EPUB logic.
3. `Transcript-first with optional enrichment.` Transcript is still the only required material; Xiaoyuzhou import is an optional helper that improves title and section framing.
4. `Source context affects notes, not raw draft.` Imported shownotes and source title influence working-notes organization but do not bypass transcript grounding at the draft layer.
5. `Inspect before generate.` Transcript normalization can be reviewed before any LLM call.
6. `2-step LLM pipeline.` Working Notes compress the transcript; Booklet Draft turns notes into readable material.
7. `EPUB built in-browser.` The EPUB archive is built in memory, with no server round-trip.
8. `Hosted beta reuses product code through a shared boundary.` The backend imports one runtime-neutral pipeline module instead of reaching into extension-oriented file paths directly.
9. `User owns their API key in local mode.` The extension stores the key locally and uses it directly with the provider.
10. `Chinese-first prompts.` Prompts are written in Chinese to match the target content.
11. `No silent fallbacks.` Failures are surfaced explicitly.
12. `Workspace persistence.` Session state is saved locally after each run, including imported source metadata.
13. `Generation history.` Past generations can be reopened, pinned, or deleted.

## Current Docs

If you want the small current doc set instead of older planning notes, start from:

- [docs/README.md](README.md)
- [docs/ir-and-prompt-spec.md](ir-and-prompt-spec.md)
