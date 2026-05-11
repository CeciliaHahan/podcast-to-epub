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

function assertString(value, label) {
  assert(typeof value === "string" && value.trim().length > 0, `${label} must be a non-empty string.`);
}

function assertBoolean(value, label) {
  assert(typeof value === "boolean", `${label} must be a boolean.`);
}

function assertStringArray(value, label) {
  assert(Array.isArray(value), `${label} must be an array.`);
  value.forEach((item, index) => {
    assertString(item, `${label}[${index}]`);
  });
}

function assertRubricScore(value, label) {
  assert(value && typeof value === "object" && !Array.isArray(value), `${label} must be an object.`);
  assert(Number.isInteger(value.score) && value.score >= 1 && value.score <= 5, `${label}.score must be an integer from 1 to 5.`);
  assertString(value.notes, `${label}.notes`);
}

function validateDeterministicSummary(value) {
  assert(value && typeof value === "object" && !Array.isArray(value), "deterministic_summary must be an object.");
  assertBoolean(value.overall_pass, "deterministic_summary.overall_pass");
  assert(Array.isArray(value.checks) && value.checks.length > 0, "deterministic_summary.checks must be a non-empty array.");
  value.checks.forEach((check, index) => {
    assert(check && typeof check === "object" && !Array.isArray(check), `deterministic_summary.checks[${index}] must be an object.`);
    assertString(check.id, `deterministic_summary.checks[${index}].id`);
    assertBoolean(check.pass, `deterministic_summary.checks[${index}].pass`);
    assertString(check.notes, `deterministic_summary.checks[${index}].notes`);
  });
}

function validateRun(value) {
  assert(value && typeof value === "object" && !Array.isArray(value), "run must be an object.");
  assertString(value.run_id, "run.run_id");
  assertString(value.evaluated_at, "run.evaluated_at");
  assertString(value.sample_set_id, "run.sample_set_id");
  assertString(value.pipeline_revision, "run.pipeline_revision");
  assertString(value.reviewer, "run.reviewer");
  if (value.baseline_reference !== undefined) {
    assertString(value.baseline_reference, "run.baseline_reference");
  }
  if (value.notes !== undefined) {
    assertString(value.notes, "run.notes");
  }
}

function validateSampleResult(value, index) {
  const prefix = `sample_results[${index}]`;
  assert(value && typeof value === "object" && !Array.isArray(value), `${prefix} must be an object.`);
  assertString(value.sample_id, `${prefix}.sample_id`);
  assertString(value.sample_type, `${prefix}.sample_type`);
  assertBoolean(value.deterministic_pass, `${prefix}.deterministic_pass`);
  assert(value.rubric && typeof value.rubric === "object" && !Array.isArray(value.rubric), `${prefix}.rubric must be an object.`);
  assertRubricScore(value.rubric.coverage, `${prefix}.rubric.coverage`);
  assertRubricScore(value.rubric.structure, `${prefix}.rubric.structure`);
  assertRubricScore(value.rubric.speaker_fidelity, `${prefix}.rubric.speaker_fidelity`);
  assertRubricScore(value.rubric.evidence_retention, `${prefix}.rubric.evidence_retention`);
  assertRubricScore(value.rubric.quote_quality, `${prefix}.rubric.quote_quality`);
  assertRubricScore(value.rubric.material_utility, `${prefix}.rubric.material_utility`);
  assert(["better", "same", "worse", "unknown"].includes(value.comparison_to_baseline), `${prefix}.comparison_to_baseline is invalid.`);
  assert(
    ["keep_as_is", "needs_prompt_adjustment", "needs_pipeline_adjustment", "fails_quality_gate"].includes(value.decision),
    `${prefix}.decision is invalid.`,
  );
  assertStringArray(value.notes, `${prefix}.notes`);
  if (value.priority_dimension_alerts !== undefined) {
    assertStringArray(value.priority_dimension_alerts, `${prefix}.priority_dimension_alerts`);
  }
}

function validateRunDecision(value) {
  assert(value && typeof value === "object" && !Array.isArray(value), "run_decision must be an object.");
  assert(
    ["pass", "pass_with_warnings", "needs_iteration", "fail"].includes(value.overall_quality_status),
    "run_decision.overall_quality_status is invalid.",
  );
  assertStringArray(value.summary_notes, "run_decision.summary_notes");
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    fail("Usage: node scripts/validate_quality_eval_record.mjs <path-to-result.json>");
  }

  const raw = await fs.readFile(filePath, "utf8");
  const parsed = JSON.parse(raw);

  assert(parsed && typeof parsed === "object" && !Array.isArray(parsed), "Top-level JSON must be an object.");
  assert(parsed.schema_version === "ebook-quality-eval-v1", "schema_version must be ebook-quality-eval-v1.");
  validateRun(parsed.run);
  validateDeterministicSummary(parsed.deterministic_summary);
  assert(Array.isArray(parsed.sample_results) && parsed.sample_results.length >= 5, "sample_results must contain at least 5 entries.");
  parsed.sample_results.forEach(validateSampleResult);
  validateRunDecision(parsed.run_decision);

  console.log(`quality eval record: ok (${filePath})`);
}

main().catch((error) => {
  console.error(error.message || error);
  process.exitCode = 1;
});
