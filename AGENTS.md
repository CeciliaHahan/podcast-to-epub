# AGENTS Guide

This repository is a small Chrome-extension project. Keep changes practical,
auditable, and easy for a solo builder to understand.

## Working Rules

1. Make one cohesive change per commit.
2. Prefer simple, explicit code over broad abstractions.
3. Surface failures clearly instead of hiding them behind silent fallbacks.
4. Keep UI work, import work, and content-quality work in separate rounds.
5. Do not commit real transcripts, private eval outputs, API keys, or local
   browser configuration.

## Public-Clean Boundary

This branch is intended to be safe to publish. It keeps the product code,
current architecture docs, and synthetic demo fixtures. It intentionally omits:

- real podcast transcripts
- internal dated eval notes
- local screenshots and store assets
- generated EPUB templates and bundled fonts
- local `.env` / `config.local.js` files

## Project Map

```text
.
├── README.md
├── extension/                 # Chrome extension UI and browser-local pipeline
├── backend/                   # Optional hosted pipeline backend
├── docs/                      # Current architecture and public docs
├── evals/ebook-quality/       # Public eval schema and synthetic sample list
├── scripts/                   # Deterministic guard scripts
├── shared/                    # Shared helper code
└── tasks/transcript-samples/  # Synthetic transcript fixtures only
```
