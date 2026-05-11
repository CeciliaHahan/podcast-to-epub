#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scripts = [
  "test_launch_mode_policy_guards.mjs",
  "test_internal_build_config_guards.mjs",
  "test_interface_language_guards.mjs",
  "test_entry_mode_state_guards.mjs",
  "test_action_state_guards.mjs",
  "test_pipeline_runtime_state_guards.mjs",
  "test_pipeline_restore_controller_guards.mjs",
  "test_pipeline_controller_guards.mjs",
  "test_pipeline_runner_guards.mjs",
  "test_pipeline_run_request_guards.mjs",
  "test_source_import_guards.mjs",
  "test_input_feedback_state_guards.mjs",
  "test_popup_state_guards.mjs",
  "test_workspace_state_guards.mjs",
  "test_restore_pipeline_ui_guards.mjs",
  "test_shared_text_guards.mjs",
  "test_llm_settings_guards.mjs",
  "test_llm_json_response_guards.mjs",
  "test_speaker_registry_guards.mjs",
];

const scriptsDir = path.dirname(fileURLToPath(import.meta.url));

for (const script of scripts) {
  const scriptPath = path.join(scriptsDir, script);
  console.log(`\n==> ${script}`);
  const result = spawnSync(process.execPath, [scriptPath], {
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

console.log("\nfast guards: ok");
