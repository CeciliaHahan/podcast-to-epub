import assert from "node:assert/strict";

import {
  HOSTED_BETA_MODE,
  PUBLIC_HOSTED_BETA_ENABLED,
  assertLaunchModeAvailable,
  getInitialLaunchMode,
  getHostedBetaOptionLabel,
  getSettingsModeHint,
  resolveLaunchModePolicy,
} from "../extension/sidepanel/launch-mode-policy.js";

{
  const policy = resolveLaunchModePolicy(HOSTED_BETA_MODE, { hostedBetaEnabled: false });
  assert.deepEqual(policy, {
    requestedMode: HOSTED_BETA_MODE,
    effectiveMode: "local",
    hostedBetaEnabled: false,
    hostedBetaUnavailable: true,
  });
}

{
  const policy = resolveLaunchModePolicy(HOSTED_BETA_MODE, { hostedBetaEnabled: true });
  assert.equal(policy.effectiveMode, HOSTED_BETA_MODE);
  assert.equal(policy.hostedBetaUnavailable, false);
}

{
  assert.equal(
    getSettingsModeHint("local", { hostedBetaEnabled: false }),
    "当前公开测试只开放本地模式；如果后续开放托管模式，这里会直接切换。",
  );
  assert.equal(
    getSettingsModeHint(HOSTED_BETA_MODE, { hostedBetaEnabled: true }),
    "托管模式下，你只需要填写后端地址；模型和 key 都由后端统一管理。",
  );
}

{
  assert.equal(getHostedBetaOptionLabel({ hostedBetaEnabled: false }), "托管模式（暂未开放）");
  assert.equal(getHostedBetaOptionLabel({ hostedBetaEnabled: true }), "托管模式（推荐）");
}

{
  assert.throws(
    () => assertLaunchModeAvailable(HOSTED_BETA_MODE, { hostedBetaEnabled: false }),
    /当前公开测试只开放本地模式/,
  );
  assert.equal(assertLaunchModeAvailable("local", { hostedBetaEnabled: false }), "local");
}

{
  assert.equal(getInitialLaunchMode(undefined, { hostedBetaEnabled: true }), HOSTED_BETA_MODE);
  assert.equal(getInitialLaunchMode(undefined, { hostedBetaEnabled: false }), "local");
  assert.equal(getInitialLaunchMode("local", { hostedBetaEnabled: true }), "local");
  assert.equal(getInitialLaunchMode(HOSTED_BETA_MODE, { hostedBetaEnabled: false }), HOSTED_BETA_MODE);
  assert.equal(getInitialLaunchMode("unexpected", { hostedBetaEnabled: true }), HOSTED_BETA_MODE);
}

{
  assert.equal(typeof PUBLIC_HOSTED_BETA_ENABLED, "boolean");
}

console.log("launch mode policy guards: ok");
