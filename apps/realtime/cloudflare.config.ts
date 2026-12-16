import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => ({
  worker: {
    name: "tetraboard-realtime",
    compatibilityDate: "2026-12-01",
    entrypoint,
    env: {
      DB: bindings.d1({
        name: "tetraboard",
        ...(mode === "development" ? { id: "00000000-0000-4000-8000-000000000008" } : {}),
      }),
      WS_RATE_LIMITER: bindings.rateLimit({ namespace: "1001", simple: { limit: 60, period: 60 } }),
    },
    exports: {
      GameRoom: exports.durableObject({ storage: "sqlite" }),
    },
  },
}));
