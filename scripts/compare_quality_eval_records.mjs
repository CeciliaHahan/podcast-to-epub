#!/usr/bin/env node

import fs from "fs/promises";

function fail(message) {
  throw new Error(message);
}

function assert(condition, message) {
  if (!condition) {
    fail(message);
  }
}

function sumRubricScores(rubric = {}) {
  return [
    rubric.coverage?.score,
    rubric.structure?.score,
    rubric.speaker_fidelity?.score,
    rubric.evidence_retention?.score,
    rubric.quote_quality?.score,
    rubric.material_utility?.score,
  ].reduce((total, value) => total + Number(value || 0), 0);
}

function compareSampleResult(baselineSample, candidateSample) {
  const dimensionDeltas = {
    coverage: candidateSample.rubric.coverage.score - baselineSample.rubric.coverage.score,
    structure: candidateSample.rubric.structure.score - baselineSample.rubric.structure.score,
    speaker_fidelity: candidateSample.rubric.speaker_fidelity.score - baselineSample.rubric.speaker_fidelity.score,
    evidence_retention: candidateSample.rubric.evidence_retention.score - baselineSample.rubric.evidence_retention.score,
    quote_quality: candidateSample.rubric.quote_quality.score - baselineSample.rubric.quote_quality.score,
    material_utility: candidateSample.rubric.material_utility.score - baselineSample.rubric.material_utility.score,
  };

  const totalDelta = sumRubricScores(candidateSample.rubric) - sumRubricScores(baselineSample.rubric);
  let computedComparison = "same";
  if (totalDelta > 0) {
    computedComparison = "better";
  } else if (totalDelta < 0) {
    computedComparison = "worse";
  }

  return {
    sample_id: candidateSample.sample_id,
    baseline_decision: baselineSample.decision,
    candidate_decision: candidateSample.decision,
    baseline_deterministic_pass: baselineSample.deterministic_pass,
    candidate_deterministic_pass: candidateSample.deterministic_pass,
    total_score_baseline: sumRubricScores(baselineSample.rubric),
    total_score_candidate: sumRubricScores(candidateSample.rubric),
    total_delta: totalDelta,
    dimension_deltas: dimensionDeltas,
    computed_comparison: computedComparison,
    declared_comparison_to_baseline: candidateSample.comparison_to_baseline,
  };
}

async function readJson(filePath) {
  return JSON.parse(await fs.readFile(filePath, "utf8"));
}

async function main() {
  const [baselinePath, candidatePath] = process.argv.slice(2);
  if (!baselinePath || !candidatePath) {
    fail("Usage: node scripts/compare_quality_eval_records.mjs <baseline.json> <candidate.json>");
  }

  const baseline = await readJson(baselinePath);
  const candidate = await readJson(candidatePath);

  assert(baseline.schema_version === "ebook-quality-eval-v1", "Baseline schema_version must be ebook-quality-eval-v1.");
  assert(candidate.schema_version === "ebook-quality-eval-v1", "Candidate schema_version must be ebook-quality-eval-v1.");
  assert(
    baseline.run.sample_set_id === candidate.run.sample_set_id,
    `sample_set_id mismatch: ${baseline.run.sample_set_id} vs ${candidate.run.sample_set_id}`,
  );

  const baselineBySampleId = new Map(baseline.sample_results.map((sample) => [sample.sample_id, sample]));
  const sampleComparisons = candidate.sample_results.map((candidateSample) => {
    const baselineSample = baselineBySampleId.get(candidateSample.sample_id);
    assert(baselineSample, `Missing baseline sample for ${candidateSample.sample_id}`);
    return compareSampleResult(baselineSample, candidateSample);
  });

  const totals = sampleComparisons.reduce(
    (acc, sample) => {
      acc[sample.computed_comparison] += 1;
      if (sample.baseline_deterministic_pass !== sample.candidate_deterministic_pass) {
        acc.deterministic_changes += 1;
      }
      if (sample.declared_comparison_to_baseline !== sample.computed_comparison) {
        acc.declared_mismatches += 1;
      }
      return acc;
    },
    {
      better: 0,
      same: 0,
      worse: 0,
      deterministic_changes: 0,
      declared_mismatches: 0,
    },
  );

  console.log(
    JSON.stringify(
      {
        baseline: {
          run_id: baseline.run.run_id,
          pipeline_revision: baseline.run.pipeline_revision,
          overall_quality_status: baseline.run_decision.overall_quality_status,
        },
        candidate: {
          run_id: candidate.run.run_id,
          pipeline_revision: candidate.run.pipeline_revision,
          overall_quality_status: candidate.run_decision.overall_quality_status,
          baseline_reference: candidate.run.baseline_reference || "",
        },
        totals,
        sample_comparisons: sampleComparisons,
      },
      null,
      2,
    ),
  );
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
