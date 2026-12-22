import { bindings, defineConfig } from "cf/config";
import { deployConfig, observability } from "../../packages/deploy-env/index.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };
import { isGateStage } from "./src/paths.ts";

export default defineConfig(({ mode }) => {
  const config = deployConfig(mode, { needsDatabase: false });
  const stage = process.env.GATE_STAGE;
  const until = process.env.GATE_UNTIL?.trim();
  if (!isGateStage(stage) && (stage !== undefined || mode === "staging" || mode === "production")) {
    throw new Error("GATE_STAGE must be stage1, stage2, or maintenance.");
  }
  if (until && [...until].length > 40) throw new Error("GATE_UNTIL must be at most 40 characters.");

  return {
    worker: {
      name: config.gateName,
      compatibilityDate: "2026-12-01",
      entrypoint,
      observability,
      workersDev: false,
      previewUrls: false,
      ...config.exposure,
      env: {
        GATE_STAGE: bindings.text(stage ?? "maintenance"),
        ...(until ? { GATE_UNTIL: bindings.text(until) } : {}),
        GATE_OWNER_KEY: bindings.secret(),
        WEB: bindings.worker({ worker: config.webName }),
        REALTIME: bindings.worker({ worker: config.realtimeName }),
        GATE_OWNER_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.gateOwner,
          simple: { limit: 5, period: 60 },
        }),
      },
    },
  };
});
