# Ebook Quality Evals

This folder stores the public evaluation skeleton for generated ebook outputs.

The important idea is simple:

- chat notes are useful for discussion
- saved files in this folder describe repeatable checks and result shape
- private benchmark transcripts and historical result records are not included in this branch

## Files

- [core-samples.json](core-samples.json)
  Public synthetic benchmark list used by the regression suite.

- [release-matrix.json](release-matrix.json)
  Public matrix for smoke and RC-style runs against synthetic fixtures.

- [quality-rubric.schema.json](quality-rubric.schema.json)
  Machine-readable schema for saved quality-eval results.

- [result-template.json](result-template.json)
  Starter template for a new eval result.

## Current release models

The formal release gate now covers:

- `google/gemini-2.5-pro`
- `google/gemini-3-flash-preview`

Shadow models may still be explored, but they do not count as the official release gate unless promoted explicitly.

## Usage

1. Run deterministic guards first.

```bash
node scripts/run_fast_guards.mjs
node scripts/test_fatal_output_guards.mjs
```

2. List the active matrix without spending model calls.

```bash
node scripts/run_model_matrix.mjs --set daily --list
```

3. Run the daily matrix when testing a single-variable quality change.

```bash
OPENROUTER_API_KEY=... node scripts/run_model_matrix.mjs --set daily
```

4. Run the RC matrix when checking release readiness.

```bash
OPENROUTER_API_KEY=... node scripts/run_model_matrix.mjs --set rc
```

5. Save scored result JSON under `results/YYYY-MM-DD/` and validate it.

```bash
node scripts/validate_quality_eval_record.mjs path/to/result.json
```

## Artifact rule

Formal matrix runs should save EPUB and JSON artifacts under:

- `backend/.dev-artifacts/quality-runs/<date>/<run-id>/`

Exploration in `/tmp` is still fine, but `/tmp` output does not count as release evidence.

## Important rule

Do not treat chat notes as the source of truth. If a quality judgment matters for a product decision or release claim, save a structured result record and keep private artifacts out of the public branch.
