export const DEFAULT_LAUNCH_MODE = "local";
export const HOSTED_BETA_MODE = "hosted_beta";
export const PUBLIC_HOSTED_BETA_ENABLED = false;

function normalizeRequestedLaunchMode(value) {
  return value === HOSTED_BETA_MODE ? HOSTED_BETA_MODE : DEFAULT_LAUNCH_MODE;
}

export function resolveLaunchModePolicy(modeInput, { hostedBetaEnabled = PUBLIC_HOSTED_BETA_ENABLED } = {}) {
  const requestedMode = normalizeRequestedLaunchMode(modeInput);
  const hostedBetaUnavailable = requestedMode === HOSTED_BETA_MODE && !hostedBetaEnabled;
  const effectiveMode = hostedBetaUnavailable ? DEFAULT_LAUNCH_MODE : requestedMode;

  return {
    requestedMode,
    effectiveMode,
    hostedBetaEnabled,
    hostedBetaUnavailable,
  };
}

export function getInitialLaunchMode(savedMode, { hostedBetaEnabled = PUBLIC_HOSTED_BETA_ENABLED } = {}) {
  if (savedMode === HOSTED_BETA_MODE || savedMode === DEFAULT_LAUNCH_MODE) {
    return savedMode;
  }
  return hostedBetaEnabled ? HOSTED_BETA_MODE : DEFAULT_LAUNCH_MODE;
}

export function getSettingsModeHint(modeInput, { hostedBetaEnabled = PUBLIC_HOSTED_BETA_ENABLED } = {}) {
  const policy = resolveLaunchModePolicy(modeInput, { hostedBetaEnabled });
  if (policy.effectiveMode === HOSTED_BETA_MODE) {
    return "托管模式下，你只需要填写后端地址；模型和 key 都由后端统一管理。";
  }
  if (!hostedBetaEnabled) {
    return "当前公开测试只开放本地模式；如果后续开放托管模式，这里会直接切换。";
  }
  return "本地模式下，API key 只保存在当前 Chrome 配置文件的本地存储里。";
}

export function getHostedBetaOptionLabel({ hostedBetaEnabled = PUBLIC_HOSTED_BETA_ENABLED } = {}) {
  return hostedBetaEnabled ? "托管模式（推荐）" : "托管模式（暂未开放）";
}

export function assertLaunchModeAvailable(modeInput, { hostedBetaEnabled = PUBLIC_HOSTED_BETA_ENABLED } = {}) {
  const policy = resolveLaunchModePolicy(modeInput, { hostedBetaEnabled });
  if (policy.hostedBetaUnavailable) {
    throw new Error("当前公开测试只开放本地模式。托管模式还没有准备好对外开放。");
  }
  return policy.effectiveMode;
}
