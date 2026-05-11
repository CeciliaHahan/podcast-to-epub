# Regression Workflow

Date: 2026-03-18  
Scope: repeatable QA flow for the current `raw transcript -> normalized transcript -> working notes -> booklet draft -> EPUB` pipeline

## 1. What This Workflow Does

This workflow turns the current research-style evaluation into a repeatable regression run.

It does three things:

1. runs the core sample set through the current 2-step pipeline
2. runs a small set of edge-case fixtures
3. validates the EPUB output structurally before you call the run successful

Important distinction:

- `edge` includes both `expect: fail` and `expect: pass` fixtures, so it still needs a real API key
- `preflight` includes only the fail-fast fixtures and can run without a key

## 2. How To Run

Run the full regression suite:

```bash
OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest
```

Run only the public synthetic core sample:

```bash
OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --suite core
```

Run only the edge-case fixtures:

```bash
OPENROUTER_API_KEY=... node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --suite edge
```

Run only the fail-fast preflight fixtures that should be rejected before any LLM call:

```bash
node scripts/run_regression_suite.mjs --out /tmp/pte-regression-latest --suite preflight
```

Rebuild EPUB for one already-generated sample JSON:

```bash
node scripts/rerun_draft_epub.mjs --root /tmp/pte-regression-latest public:mini-roundtable
```

## 3. Output Layout

The runner writes:

- `/tmp/pte-regression-latest/json/<sample>.json`
- `/tmp/pte-regression-latest/epubs/<sample>.epub`
- `/tmp/pte-regression-latest/regression-summary.json`

The JSON file stores:

- normalized transcript
- working notes
- booklet draft
- EPUB metadata
- EPUB validation result

## 4. What Counts As A Pass

For a normal sample, the run passes only if all of these are true:

1. `working notes` are generated successfully.
2. `booklet draft` is generated successfully.
3. the EPUB file is written.
4. the EPUB validator finds the required ZIP and EPUB entries.
5. the output title is not a garbage title such as a greeting, a date, or a spoken sentence.

For an edge-case fixture marked as `expect: fail`, the run passes only if the fixture is rejected before LLM generation.

## 5. Launch Gate

Treat the product as launch-ready only when all of the following are true:

1. The core sample set, including the mini roundtable, all pass the regression suite.
2. The edge-case fixtures fail or pass exactly as expected.
3. No sample produces an invalid EPUB archive.
4. `regression-summary.json` shows zero unexpected failures.
5. The current QA scripts match the current 2-step pipeline, not the old archive-only outline flow.
6. The `preflight` suite rejects empty or metadata-only input before any LLM generation starts.

If any of these fail, the product is not launch-ready yet.

## 6. What This Does Not Solve

This workflow checks repeatability and output structure.

It does not replace manual reading of the content.
You still need to inspect quality for:

- title quality
- speaker fidelity
- quote selection
- how much the draft flattens a conversation

Those are the job of the quality review docs and the content-focused agent.
