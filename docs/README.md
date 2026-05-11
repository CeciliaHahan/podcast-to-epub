# Docs Guide

This folder keeps the public documents that describe the current system shape.

Current validated product baseline:

- transcript-first sidepanel workflow
- optional Xiaoyuzhou URL import for source enrichment
- local mode is the current public path
- hosted code lives in the repo, but the public default is local mode
- the validated source-import milestone is tagged as `v2.0-source-import-baseline`

If you want to understand the project today, read these first:

1. [ir-and-prompt-spec.md](ir-and-prompt-spec.md)
   The current IR and prompt boundary.
2. [architecture.md](architecture.md)
   The current system-level structure.
3. [regression-workflow.md](regression-workflow.md)
   The current QA and validation path.

## Current Docs

- [ir-and-prompt-spec.md](ir-and-prompt-spec.md)
  What the current IR looks like, what each prompt consumes, and what each stage is allowed to decide.

- [architecture.md](architecture.md)
  System-level structure across extension, backend, LLM calls, and EPUB export.

- [regression-workflow.md](regression-workflow.md)
  How to run repeatable QA and what counts as a pass.

- [local-only-beta-release.md](local-only-beta-release.md)
  Historical release note for the first bring-your-own-key public beta, kept as rollout history rather than current product positioning.

- [public-beta-copy-pack.md](public-beta-copy-pack.md)
  Current outward-facing copy pack for the extension beta, written to avoid overcommitting on rollout timing while keeping the local path clear.

- [public-beta-announcement.md](public-beta-announcement.md)
  Current outward-facing announcement copy for the extension beta, plus short variants for posts and friend invites.

- [privacy-policy.md](privacy-policy.md)
  Public privacy-policy text from the earlier public beta. Left unchanged in this pass.

- [section-structure-modes.md](section-structure-modes.md)
  The current draft-layer section shapes: contrast-heavy vs evidence-heavy.

## Public Branch Boundary

This public repository intentionally excludes internal planning docs, dated eval archives, private screenshots, private transcript samples, generated artifacts, local deployment notes, and the original private repository history. If you see terms like `Outline` or `book outline` in older discussions, treat them as historical vocabulary from an older pipeline shape.
