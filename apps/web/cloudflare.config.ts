import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "tetraboard-web",
    compatibilityDate: "2026-12-01",
    env: {
      GAME_ROOM: bindings.durableObject({
        worker: "tetraboard-realtime",
        exportName: "GameRoom",
      }),
    },
  },
});
