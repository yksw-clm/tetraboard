import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineProject } from "vitest/config";

const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));

export default defineProject({
  plugins: [
    cloudflareTest({
      config: true,
      miniflare: {
        d1Databases: { DB: "00000000-0000-4000-8000-000000000008" },
        // テストだけの service binding。realtime の Worker の /ws/* を呼ぶ。
        serviceBindings: { REALTIME: "tetraboard-realtime" },
        workers: [
          {
            // auxiliary Worker は cloudflare.config.ts を読めないので、apps/realtime/cloudflare.config.ts と揃える。
            name: "tetraboard-realtime",
            modules: true,
            // scriptPath がテストの作業ディレクトリの外を指すので、リポジトリのルートをモジュールの根にする。
            modulesRoot: fileURLToPath(new URL("../..", import.meta.url)),
            scriptPath: fileURLToPath(
              new URL(
                "../realtime/.cloudflare/output/v1/workers/default/bundle/index.js",
                import.meta.url,
              ),
            ),
            compatibilityDate: "2026-12-01",
            // 画面の Worker と同じ ID の D1 を使う。
            d1Databases: { DB: "00000000-0000-4000-8000-000000000008" },
            durableObjects: { GameRoom: { className: "GameRoom", useSQLite: true } },
            ratelimits: {
              WS_RATE_LIMITER: { namespace_id: "1001", simple: { limit: 60, period: 60 } },
            },
          },
        ],
      },
    }),
  ],
  test: {
    name: "workers",
    include: ["src/lib/server/**/*.test.ts"],
    setupFiles: ["./test/workers-setup.ts"],
    globalSetup: ["./test/build-realtime.ts"],
    provide: { migrations },
  },
});
