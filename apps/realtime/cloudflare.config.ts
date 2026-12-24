import { bindings, defineConfig, exports, triggers } from "cf/config";
import { deployConfig, observability } from "../../packages/deploy-env/index.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  const config = deployConfig(mode);
  return {
    worker: {
      name: config.realtimeName,
      compatibilityDate: "2026-12-01",
      entrypoint,
      observability,
      ...config.exposure,
      triggers: [
        ...(config.realtimeRoute ? [triggers.fetch(config.realtimeRoute)] : []),
        triggers.scheduled({ schedule: "23 * * * *" }),
        triggers.scheduled({ schedule: "*/5 * * * *" }),
      ],
      env: {
        DB: bindings.d1(config.database),
        ...(config.engineBinding ? { ENGINE: bindings.worker({ worker: config.engineName }) } : {}),
        ...(config.engineFake ? { ENGINE_FAKE: bindings.text("on") } : {}),
        WEEKLY_TOURNAMENTS: bindings.text(config.weeklyTournaments),
        ...(config.usageDataset
          ? { USAGE_EVENTS: bindings.analyticsEngineDataset({ name: config.usageDataset }) }
          : {}),
        // 鍵が未設定でもデプロイでき、公開鍵を設定した場合は秘密鍵の置き忘れを検出する。
        ...(config.vapidPublicKey
          ? {
              VAPID_PUBLIC_KEY: bindings.text(config.vapidPublicKey),
              VAPID_PRIVATE_KEY: bindings.secret(),
            }
          : {}),
        START_SWITCH_KEY: bindings.secret(),
        START_SWITCH_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.startSwitch,
          simple: { limit: 5, period: 60 },
        }),
        WS_RATE_LIMITER: bindings.rateLimit({
          namespace: config.rateLimit.ws,
          simple: { limit: 60, period: 60 },
        }),
      },
      exports: {
        TournamentQueue: exports.durableObject({ storage: "sqlite" }),
        MatchQueue: exports.durableObject({ storage: "sqlite" }),
        GameRoom: exports.durableObject({ storage: "sqlite" }),
        StartSwitch: exports.durableObject({ storage: "sqlite" }),
      },
    },
  };
});
