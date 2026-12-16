import { defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "tetraboard-realtime",
    compatibilityDate: "2026-12-01",
    entrypoint,
    exports: {
      GameRoom: exports.durableObject({ storage: "sqlite" }),
    },
  },
});
