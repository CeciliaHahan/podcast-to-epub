import assert from "node:assert/strict";

import { loadInternalBuildConfig } from "../extension/sidepanel/internal-build-config.js";

{
  const config = await loadInternalBuildConfig({
    importConfigModule: async () => ({
      INTERNAL_HOSTED_BETA_ENABLED: true,
      INTERNAL_HOSTED_BETA_BACKEND_URL: " https://pte-hosted.up.railway.app/ ",
    }),
  });
  assert.deepEqual(config, {
    hostedBetaEnabled: true,
    hostedBetaBackendUrl: "https://pte-hosted.up.railway.app/",
    debugCaptureEnabled: false,
    debugCaptureBackendUrl: "",
  });
}

{
  const config = await loadInternalBuildConfig({
    importConfigModule: async () => {
      throw new Error("Cannot find module './config.local.js'");
    },
  });
  assert.deepEqual(config, {
    hostedBetaEnabled: false,
    hostedBetaBackendUrl: "",
    debugCaptureEnabled: false,
    debugCaptureBackendUrl: "",
  });
}

{
  const config = await loadInternalBuildConfig({
    importConfigModule: async () => ({
      INTERNAL_HOSTED_BETA_ENABLED: false,
      INTERNAL_HOSTED_BETA_BACKEND_URL: "   ",
    }),
  });
  assert.deepEqual(config, {
    hostedBetaEnabled: false,
    hostedBetaBackendUrl: "",
    debugCaptureEnabled: false,
    debugCaptureBackendUrl: "",
  });
}

{
  const config = await loadInternalBuildConfig({
    importConfigModule: async () => ({
      INTERNAL_DEBUG_CAPTURE_ENABLED: true,
      INTERNAL_DEBUG_CAPTURE_BACKEND_URL: " https://pte-hosted.up.railway.app/ ",
    }),
  });
  assert.deepEqual(config, {
    hostedBetaEnabled: false,
    hostedBetaBackendUrl: "",
    debugCaptureEnabled: true,
    debugCaptureBackendUrl: "https://pte-hosted.up.railway.app/",
  });
}

console.log("internal build config guards: ok");
