import { fileURLToPath } from "node:url";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineProject } from "vitest/config";
import { deployConfig, localD1Id } from "../../packages/deploy-env/index.ts";
import { clientErrorsScript } from "./src/vite/client-errors-script.ts";

const migrations = await readD1Migrations(fileURLToPath(new URL("./migrations", import.meta.url)));
const { realtimeName, rateLimit } = deployConfig("test");

export default defineProject({
  plugins: [
    clientErrorsScript(),
    cloudflareTest({
      // 画面の Worker の設定から、お気に入りを含む回数制限の binding を読む。
      config: true,
      miniflare: {
        d1Databases: { DB: localD1Id },
        // テストだけの service binding。realtime の Worker の /ws/* を呼ぶ。
        serviceBindings: { REALTIME: realtimeName },
        workers: [
          {
            // auxiliary Worker は cloudflare.config.ts を読めないので、apps/realtime/cloudflare.config.ts と揃える。
            name: realtimeName,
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
            d1Databases: { DB: localD1Id },
            durableObjects: {
              TournamentQueue: { className: "TournamentQueue", useSQLite: true },
              MatchQueue: { className: "MatchQueue", useSQLite: true },
              GameRoom: { className: "GameRoom", useSQLite: true },
              StartSwitch: { className: "StartSwitch", useSQLite: true },
            },
            ratelimits: {
              WS_RATE_LIMITER: { namespace_id: rateLimit.ws, simple: { limit: 60, period: 60 } },
              START_SWITCH_RATE_LIMITER: {
                namespace_id: rateLimit.startSwitch,
                simple: { limit: 5, period: 60 },
              },
            },
          },
        ],
      },
    }),
  ],
  test: {
    name: "workers",
    include: ["src/lib/server/**/*.test.ts"],
    exclude: ["src/lib/server/client-errors/http.test.ts"],
    setupFiles: ["./test/workers-setup.ts"],
    globalSetup: ["./test/build-realtime.ts"],
    provide: { migrations },
  },
});
