const DEFAULT_INTERNAL_BUILD_CONFIG = Object.freeze({
  hostedBetaEnabled: false,
  hostedBetaBackendUrl: "",
  debugCaptureEnabled: false,
  debugCaptureBackendUrl: "",
});

function normalizeOptionalString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function isMissingConfigModuleError(error) {
  const message = String(error?.message || error || "");
  return /Failed to fetch dynamically imported module|Cannot find module|ERR_MODULE_NOT_FOUND|Importing a module script failed|404|not found/i.test(
    message,
  );
}

export async function loadInternalBuildConfig({
  importConfigModule = () => import("./config.local.js"),
} = {}) {
  try {
    const module = await importConfigModule();
    return {
      hostedBetaEnabled: module.INTERNAL_HOSTED_BETA_ENABLED === true,
      hostedBetaBackendUrl: normalizeOptionalString(module.INTERNAL_HOSTED_BETA_BACKEND_URL),
      debugCaptureEnabled: module.INTERNAL_DEBUG_CAPTURE_ENABLED === true,
      debugCaptureBackendUrl: normalizeOptionalString(module.INTERNAL_DEBUG_CAPTURE_BACKEND_URL),
    };
  } catch (error) {
    if (!isMissingConfigModuleError(error)) {
      console.warn("Ignoring invalid internal build config and falling back to public defaults.", error);
    }
    return { ...DEFAULT_INTERNAL_BUILD_CONFIG };
  }
}
