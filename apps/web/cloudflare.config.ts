import { bindings, defineConfig } from "cf/config";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "tetraboard-web",
    compatibilityDate: "2026-12-01",
    env: {
      DB: bindings.d1({
        name: "tetraboard",
        // db:migrate と開発サーバーだけが使うローカル D1 の ID。
        ...(mode === "development" ? { id: "00000000-0000-4000-8000-000000000008" } : {}),
      }),
      GUEST_RATE_LIMITER: bindings.rateLimit({
        namespace: "1002",
        simple: { limit: 20, period: 60 },
      }),
      // period を変えたら、ルーム API の Retry-After も合わせる。
      ROOM_CREATE_RATE_LIMITER: bindings.rateLimit({
        namespace: "1003",
        simple: { limit: 10, period: 60 },
      }),
      ROOM_ACCESS_RATE_LIMITER: bindings.rateLimit({
        namespace: "1004",
        simple: { limit: 60, period: 60 },
      }),
      GAME_ROOM: bindings.durableObject({
        worker: "tetraboard-realtime",
        exportName: "GameRoom",
      }),
    },
  },
}));
