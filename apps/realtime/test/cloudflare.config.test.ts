import { afterEach, expect, test, vi } from "vitest";
import { localD1Id } from "../../../packages/deploy-env/index.ts";
import realtimeConfig from "../cloudflare.config.ts";

// Node では cf-worker のエントリーポイントが使う cloudflare:workers を読み込めない。
vi.mock("../src/index.ts", () => ({}));

afterEach(() => vi.unstubAllEnvs());

const stagingD1Id = "11111111-1111-4111-8111-111111111111";

test.each([
  { mode: "staging", environment: "staging", dbName: "tetraboard-staging-apac", dbId: stagingD1Id },
  { mode: "production", environment: "prod", dbName: "tetraboard-prod", dbId: undefined },
  { mode: "development", environment: "local", dbName: "tetraboard", dbId: localD1Id },
  { mode: "test", environment: "local", dbName: "tetraboard", dbId: undefined },
  { mode: undefined, environment: "local", dbName: "tetraboard", dbId: undefined },
])("$mode の realtime Worker の設定", async ({ mode, environment, dbName, dbId }) => {
  const staging = mode === "staging";
  vi.stubEnv("D1_DATABASE_ID", staging ? stagingD1Id : undefined);
  vi.stubEnv("VAPID_PUBLIC_KEY", undefined);
  vi.stubEnv("ENGINE_WORKER", environment === "local" ? undefined : "ignored-engine");
  const { worker } = await realtimeConfig({ mode, isPreview: false });
  expect(worker.name).toBe(`tetraboard-${environment}-realtime`);
  const exposed = environment === "local" ? undefined : false;
  expect(worker.workersDev).toBe(exposed);
  expect(worker.previewUrls).toBe(exposed);
  expect(worker.observability).toEqual({
    enabled: true,
    redactQueryString: true,
    logs: { enabled: true, invocationLogs: false, persist: true, headSamplingRate: 1 },
  });
  const stagingRoute = expect.objectContaining({
    pattern: "next.tetraboard.net/ws/*",
    zone: "tetraboard.net",
  });
  const cron = expect.objectContaining({ schedule: "23 * * * *" });
  const pushCron = expect.objectContaining({ schedule: "*/5 * * * *" });
  expect(worker.triggers).toEqual(staging ? [stagingRoute, cron, pushCron] : [cron, pushCron]);
  expect(worker.env.DB.name).toBe(dbName);
  expect(worker.env.DB.id).toBe(dbId);
  if (staging) {
    expect(worker.env.ENGINE).toMatchObject({ worker: "tetraboard-staging-engine" });
  } else {
    expect(worker.env).not.toHaveProperty("ENGINE");
  }
  expect(worker.env.ENGINE_FAKE?.value).toBe(environment === "local" ? "on" : undefined);
  expect(Object.hasOwn(worker.env, "ENGINE_FAKE")).toBe(environment === "local");
  expect(worker.env.WEEKLY_TOURNAMENTS.value).toBe(environment === "prod" ? "closed" : "open");
  const usageDataset = environment === "prod" ? undefined : `tetraboard_${environment}_events`;
  expect(worker.env.USAGE_EVENTS?.name).toBe(usageDataset);
  expect(worker.env.WS_RATE_LIMITER.namespace).toBe(staging ? "2001" : "1001");
  expect(worker.env.START_SWITCH_RATE_LIMITER).toMatchObject({
    namespace: staging ? "2010" : "1010",
    simple: { limit: 5, period: 60 },
  });
  expect(worker.env).not.toHaveProperty("VAPID_PRIVATE_KEY");
  expect(worker.env).not.toHaveProperty("VAPID_PUBLIC_KEY");
  expect(worker.env.START_SWITCH_KEY).toEqual(expect.objectContaining({ type: "secret" }));
  expect(worker.exports.TournamentQueue).toEqual(expect.objectContaining({ storage: "sqlite" }));
  expect(worker.exports.MatchQueue).toEqual(expect.objectContaining({ storage: "sqlite" }));
  expect(worker.exports.StartSwitch).toEqual(expect.objectContaining({ storage: "sqlite" }));
});

test("公開鍵があるときだけ秘密鍵の binding を宣言する", async () => {
  const publicKey =
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  vi.stubEnv("VAPID_PUBLIC_KEY", publicKey);
  const { worker } = await realtimeConfig({ mode: "production", isPreview: false });
  expect(worker.env.VAPID_PUBLIC_KEY).toMatchObject({ type: "text", value: publicKey });
  expect(worker.env.VAPID_PRIVATE_KEY).toMatchObject({ type: "secret" });
});

test("staging の D1 ID がなければ設定の評価で失敗する", () => {
  vi.stubEnv("D1_DATABASE_ID", undefined);
  expect(() => realtimeConfig({ mode: "staging", isPreview: false })).toThrow(
    /D1_DATABASE_ID.*staging/,
  );
});

test("公開鍵が空白だけなら VAPID binding を宣言しない", async () => {
  vi.stubEnv("VAPID_PUBLIC_KEY", " \t\n ");
  const { worker } = await realtimeConfig({ mode: "production", isPreview: false });
  expect(worker.env).not.toHaveProperty("VAPID_PUBLIC_KEY");
  expect(worker.env).not.toHaveProperty("VAPID_PRIVATE_KEY");
});

test("手元では ENGINE_WORKER があれば指定した Worker につなぐ", async () => {
  vi.stubEnv("ENGINE_WORKER", "local-engine");
  const { worker } = await realtimeConfig({ mode: "development", isPreview: false });
  expect(worker.env.ENGINE).toMatchObject({ worker: "local-engine" });
  expect(worker.env).not.toHaveProperty("ENGINE_FAKE");
});
