import { bindings, defineConfig, exports, triggers } from "cf/config";
import { deployConfig } from "../../packages/deploy-env/index.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  const config = deployConfig(mode);
  return {
    worker: {
      name: config.realtimeName,
      compatibilityDate: "2026-12-01",
      entrypoint,
      ...config.exposure,
      ...(config.realtimeRoute ? { triggers: [triggers.fetch(config.realtimeRoute)] } : {}),
      env: {
        DB: bindings.d1(config.database),
        WS_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.ws,
          simple: { limit: 60, period: 60 },
        }),
      },
      exports: {
        GameRoom: exports.durableObject({ storage: "sqlite" }),
      },
    },
  };
});
