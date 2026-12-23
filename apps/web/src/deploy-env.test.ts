import { readFileSync } from "node:fs";
import { afterEach, expect, test, vi } from "vitest";
import { deployConfig, localD1Id, stagingHost } from "../../../packages/deploy-env/index.ts";
import webConfig from "../cloudflare.config.ts";
import { securityHeaders, strictTransportSecurity } from "./lib/server/security-headers.ts";

const legacyNames = [
  "tetraboard-web",
  "tetraboard-2026",
  "tetraboard-dev",
  "tetraboard-web-dev",
  "tetraboard-web-local",
  "tetraboard-worker",
  "tetraboard-ai-prod",
  "tetraboard-ai-dev",
  "tetraboard-ai-validation",
  "tetraboard-2026-prod-db",
  "tetraboard-dev-db",
  "tetraboard-lobby-local",
];
const legacyHosts = ["tetraboard.net", "www.tetraboard.net", "dev.tetraboard.net"];

afterEach(() => vi.unstubAllEnvs());

test.each([
  { mode: "staging", environment: "staging", dbName: "tetraboard-staging-apac" },
  { mode: "production", environment: "prod", dbName: "tetraboard-prod" },
  { mode: "development", environment: "local", dbName: "tetraboard" },
  { mode: "test", environment: "local", dbName: "tetraboard" },
  { mode: undefined, environment: "local", dbName: "tetraboard" },
])("$mode の Worker と D1 の設定", async ({ mode, environment, dbName }) => {
  const staging = environment === "staging";
  vi.stubEnv("D1_DATABASE_ID", staging ? "11111111-1111-4111-8111-111111111111" : undefined);
  const config = deployConfig(mode);
  const { worker } = await webConfig({ mode, isPreview: false });
  expect(worker.name).toBe(`tetraboard-${environment}-web`);
  expect(config.realtimeName).toBe(`tetraboard-${environment}-realtime`);
  expect(config.gateName).toBe(`tetraboard-${environment}-gate`);
  expect(config.database.name).toBe(dbName);
  expect(worker.env.DB.name).toBe(dbName);
  expect(config.weeklyTournaments).toBe(environment === "prod" ? "closed" : "open");
  expect(worker.env.WEEKLY_TOURNAMENTS.value).toBe(config.weeklyTournaments);
  expect(config.coverUploads).toBe(environment === "prod" ? "closed" : "open");
  expect(worker.env.COVER_UPLOADS.value).toBe(config.coverUploads);
  expect(config.avatarUploads).toBe(environment === "prod" ? "closed" : "open");
  expect(worker.env.AVATAR_UPLOADS.value).toBe(config.avatarUploads);
  expect(config.imageBucket).toBe(`tetraboard-${environment}-images`);
  expect(worker.env.IMAGE_BUCKET.name).toBe(config.imageBucket);
  expect(worker.env.IMAGE_UPLOAD_RATE_LIMITER).toMatchObject({
    namespace: staging ? "2013" : "1013",
    simple: { limit: 10, period: 60 },
  });
  for (const name of [worker.name, config.realtimeName, worker.env.DB.name]) {
    expect(legacyNames).not.toContain(name);
    expect(name).not.toMatch(/^tetraboard-ai-/);
  }
  expect(worker.env.MATCH_QUEUE).toMatchObject({
    worker: config.realtimeName,
    exportName: "MatchQueue",
  });
  expect(worker.env.TOURNAMENT_QUEUE).toMatchObject({
    worker: config.realtimeName,
    exportName: "TournamentQueue",
  });
  expect(worker.env.TOURNAMENT_TICKET_RATE_LIMITER).toMatchObject({
    namespace: staging ? "2021" : "1021",
    simple: { limit: 30, period: 60 },
  });
  expect(worker.env.RATED_TICKET_RATE_LIMITER.namespace).toBe(staging ? "2017" : "1017");
  expect(worker.env.PREMIUM_RATE_LIMITER.namespace).toBe(staging ? "2018" : "1018");
  expect(worker.env.LOGIN_METHOD_RATE_LIMITER.namespace).toBe(staging ? "2019" : "1019");
  expect(worker.env.GAME_ROOM.worker).toBe(config.realtimeName);
  // 本番は、プライバシーポリシーの改定が出るまで計測のデータセットを持たない（ADR の利用状況の計測）。
  const usageDataset = environment === "prod" ? undefined : `tetraboard_${environment}_events`;
  expect(config.usageDataset).toBe(usageDataset);
  expect(worker.env.USAGE_EVENTS?.name).toBe(usageDataset);
  // 出来事を読む Analytics SQL はローカルで動かないので、データセットのあるステージングにだけ付く（ADR 0116）。
  expect(worker.env.USAGE_SQL).toEqual(staging ? { type: "analytics-sql" } : undefined);
  expect(worker.env.USAGE_DATASET?.value).toBe(staging ? usageDataset : undefined);
  expect(worker.env.DEPLOY_ENV?.value).toBe(environment === "local" ? undefined : mode);
  expect(worker.env.DB.id).toBe(
    staging ? process.env.D1_DATABASE_ID : mode === "development" ? localD1Id : undefined,
  );
  const { tournamentTicket, clientError, ...reserved } = config.rateLimit;
  expect(tournamentTicket).toBe(staging ? "2021" : "1021");
  expect(clientError).toBe(staging ? "2023" : "1023");
  expect(Object.values(reserved)).toEqual(
    Array.from({ length: 20 }, (_, i) => String((staging ? 2001 : 1001) + i)),
  );
  const exposed = environment === "local" ? undefined : false;
  expect(worker.workersDev).toBe(exposed);
  expect(worker.previewUrls).toBe(exposed);
  expect(worker.observability).toEqual({
    enabled: true,
    redactQueryString: true,
    logs: { enabled: true, invocationLogs: false, persist: true, headSamplingRate: 1 },
  });
  expect(worker.domains).toEqual(staging ? ["next.tetraboard.net"] : undefined);
  expect(config.realtimeRoute).toEqual(
    staging ? { pattern: "next.tetraboard.net/ws/*", zone: "tetraboard.net" } : undefined,
  );
  const hosts = [
    ...(worker.domains ?? []),
    ...(config.realtimeRoute ? [config.realtimeRoute.pattern.split("/")[0]] : []),
  ];
  expect(hosts.filter((host) => legacyHosts.includes(host!))).toEqual([]);
});

test("VAPID の公開鍵の前後の空白を除き、形が違うときは値を出さずに失敗する", () => {
  const publicKey =
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
  vi.stubEnv("VAPID_PUBLIC_KEY", ` ${publicKey}  `);
  expect(deployConfig("production").vapidPublicKey).toBe(publicKey);
  vi.stubEnv("VAPID_PUBLIC_KEY", "  \t\n ");
  expect(deployConfig("production").vapidPublicKey).toBeUndefined();
  vi.stubEnv("VAPID_PUBLIC_KEY", "invalid-public-key");
  expect(() => deployConfig("production")).toThrow(
    /^VAPID_PUBLIC_KEY の形が違います（[^a-z]*[^）]*）$/u,
  );
});

const perMinute = (limit: number) => ({ limit, period: 60 });

// 断ったときの Retry-After（60 秒）は period と合わせる。手元のテストは limiter を差し替えて
// 応答を確かめるので、回数と秒はここで設定から確かめる。上限を足したら、ここにも足す。
test("画面の Worker の接続元の上限", async () => {
  const { worker } = await webConfig({ mode: "production", isPreview: false });
  const limits = Object.fromEntries(
    Object.entries(worker.env).flatMap(([name, binding]) =>
      binding.type === "rate-limit" ? [[name, binding.simple]] : [],
    ),
  );
  expect(limits).toEqual({
    GUEST_RATE_LIMITER: perMinute(20),
    LOGIN_RATE_LIMITER: perMinute(10),
    LOGIN_METHOD_RATE_LIMITER: perMinute(5),
    ROOM_CREATE_RATE_LIMITER: perMinute(10),
    RATED_TICKET_RATE_LIMITER: perMinute(30),
    TOURNAMENT_TICKET_RATE_LIMITER: perMinute(30),
    PREMIUM_RATE_LIMITER: perMinute(10),
    ROOM_ACCESS_RATE_LIMITER: perMinute(60),
    ROOM_SHAPE_RATE_LIMITER: perMinute(60),
    REPORT_RATE_LIMITER: perMinute(10),
    PLAYERS_RATE_LIMITER: perMinute(60),
    PUSH_RATE_LIMITER: perMinute(20),
    FEEDBACK_RATE_LIMITER: perMinute(5),
    PROFILE_RATE_LIMITER: perMinute(20),
    FAVORITE_RATE_LIMITER: perMinute(30),
    IMAGE_UPLOAD_RATE_LIMITER: perMinute(10),
    USAGE_RATE_LIMITER: perMinute(60),
    USAGE_VISIT_RATE_LIMITER: perMinute(30),
    CLIENT_ERROR_RATE_LIMITER: perMinute(10),
  });
});

test("staging の D1 ID がなければ設定の評価で失敗する", () => {
  vi.stubEnv("D1_DATABASE_ID", undefined);
  expect(() => webConfig({ mode: "staging", isPreview: false })).toThrow(/D1_DATABASE_ID.*staging/);
});

test("静的ファイルの規則は画面の Worker と同じ値を返す", () => {
  const headers = readFileSync(new URL("../_headers", import.meta.url), "utf8");
  const rules = headers.split(/\r?\n/).filter((line) => line.trim() && !line.startsWith("#"));
  expect(rules).toEqual([
    "/*",
    `  X-Content-Type-Options: ${securityHeaders["X-Content-Type-Options"]}`,
    `  Referrer-Policy: ${securityHeaders["Referrer-Policy"]}`,
    `https://${stagingHost}/*`,
    "  ! X-Robots-Tag",
    "  X-Robots-Tag: noindex, nofollow",
    `  Strict-Transport-Security: ${strictTransportSecurity}`,
    "https://tetraboard.net/*",
    `  Strict-Transport-Security: ${strictTransportSecurity}`,
    "/avatars/v1/*",
    "  Cache-Control: public, max-age=31536000, immutable",
    "/badges/v1/*",
    "  Cache-Control: public, max-age=31536000, immutable",
  ]);
});
