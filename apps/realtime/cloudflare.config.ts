import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "tetraboard-realtime",
    compatibilityDate: "2026-12-01",
    entrypoint,
    env: {
      WS_RATE_LIMITER: bindings.rateLimit({ namespace: "1001", simple: { limit: 60, period: 60 } }),
    },
    exports: {
      GameRoom: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
