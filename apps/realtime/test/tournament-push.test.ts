import { createScheduledController } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import worker from "../src/index.ts";
import {
  MAX_SENDS_PER_RUN,
  sendTournamentStarts,
  TOURNAMENT_PUSH_BUDGET_MS,
} from "../src/push/tournament-start.ts";

const now = Date.parse("2026-12-26T10:50:00Z");
const day = 86_400_000;
const start = now + 600_000;
const deadline = now + TOURNAMENT_PUSH_BUDGET_MS;
const next = now + 300_000;
const p256dh =
  "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4";
const auth = "BTBZMqHH6r4Tts7J_aSIgg";
const uaPrivate = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94";
const from = (value: string) =>
  Uint8Array.from(atob(value.replaceAll("-", "+").replaceAll("_", "/")), (char) =>
    char.charCodeAt(0),
  );
const encode = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/u, "");

async function derive(
  key: ArrayBuffer,
  salt: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bits: number,
) {
  const imported = await crypto.subtle.importKey("raw", key, "HKDF", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, imported, bits);
}

async function payload(body: Uint8Array<ArrayBuffer>) {
  const curve = { name: "ECDH", namedCurve: "P-256" };
  const recipient = from(p256dh);
  const sender = body.slice(21, 86);
  const senderKey = await crypto.subtle.importKey("raw", sender, curve, false, []);
  const privateKey = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      d: uaPrivate,
      x: encode(recipient.slice(1, 33)),
      y: encode(recipient.slice(33)),
    },
    curve,
    false,
    ["deriveBits"],
  );
  const algorithm = { name: "ECDH", public: senderKey };
  const shared = await crypto.subtle.deriveBits(algorithm, privateKey, 256);
  const encoder = new TextEncoder();
  const info = Uint8Array.of(...encoder.encode("WebPush: info\0"), ...recipient, ...sender);
  const ikm = await derive(shared, from(auth), info, 256);
  const cek = await derive(
    ikm,
    body.slice(0, 16),
    encoder.encode("Content-Encoding: aes128gcm\0"),
    128,
  );
  const iv = await derive(ikm, body.slice(0, 16), encoder.encode("Content-Encoding: nonce\0"), 96);
  const key = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const decrypted = new Uint8Array(
    await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, body.slice(86)),
  );
  return JSON.parse(new TextDecoder().decode(decrypted.slice(0, -1)));
}

async function vapidKeys() {
  const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  return {
    subject: "https://tetraboard.net",
    publicKey: encode(
      new Uint8Array((await crypto.subtle.exportKey("raw", pair.publicKey)) as ArrayBuffer),
    ),
    privateKey: ((await crypto.subtle.exportKey("jwk", pair.privateKey)) as JsonWebKey).d!,
  };
}

function tournament(
  number: number,
  startsAt: number,
  game = "four-shogi",
  cancelled: number | null = null,
) {
  return env.DB.prepare(`
    INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, created_at)
    VALUES (?, ?, ?, 'special', ?, ?, ?, ?, 0)
  `).bind(
    `push-${number}`,
    number,
    game,
    startsAt,
    startsAt + 7_200_000,
    '{"timeControl":{"mainMs":300000,"byoyomiMs":0}}',
    cancelled,
  );
}

function subscription(
  id: number,
  shogi = 1,
  reversi = 0,
  failures = 0,
  seenAt = now,
  rejected = 0,
) {
  return env.DB.prepare(`
    INSERT INTO push_subscriptions (id, endpoint, p256dh, auth, four_shogi, four_reversi, created_at, seen_at, fail_count, rejected_count, owner_id)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 'test-owner')
  `).bind(
    id,
    `https://fcm.googleapis.com/wp/${id}`,
    p256dh,
    auth,
    shogi,
    reversi,
    seenAt,
    failures,
    rejected,
  );
}

const check = () =>
  env.DB.prepare("SELECT id, fail_count FROM push_subscriptions ORDER BY id").raw();
const progress = () =>
  env.DB.prepare(
    "SELECT tournament_id, last_subscription_id, finished_at FROM tournament_pushes ORDER BY tournament_id",
  ).raw();

beforeEach(async () => {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM tournaments WHERE id LIKE 'push-%'"),
    env.DB.prepare("DELETE FROM push_subscriptions"),
  ]);
  vi.spyOn(Date, "now").mockReturnValue(now);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("時間とゲームで絞り、大会の文を送り、完了した回を送り直さない", async () => {
  await env.DB.batch([
    tournament(50, start),
    tournament(51, start + 1),
    tournament(52, now),
    tournament(53, start, "four-shogi", now),
    tournament(54, start, "four-reversi"),
    subscription(1),
    subscription(2, 0, 1),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
  const options = { vapid, fetcher, deadline };
  const counts = await sendTournamentStarts(env.DB, now, options);
  expect(counts).toEqual({ tournaments: 2, sent: 2, gone: 0, failed: 0 });
  const shogi = fetcher.mock.calls.find(([url]) => String(url).endsWith("/1"))?.[1];
  const headers = new Headers(shogi?.headers);
  expect(shogi?.redirect).toBe("manual");
  expect(headers.get("TTL")).toBe("7200");
  expect(headers.get("Topic")).toBe("tournament-50");
  expect(headers.get("Urgency")).toBe("high");
  expect(await payload(shogi?.body as Uint8Array<ArrayBuffer>)).toEqual({
    title: "四人将棋大会が 20:00 に始まります",
    body: "第50回・持ち時間 5分・切れ負け。22:00 まで、いつでも参加できます。",
    url: "/tournaments/50",
    tag: "tournament-50",
  });
  fetcher.mockClear();
  expect((await sendTournamentStarts(env.DB, now, options)).tournaments).toBe(0);
  expect(fetcher).not.toHaveBeenCalled();
});

test("100 件目まで送ったところで打ち切り、次の回で続きを送る", async () => {
  await env.DB.batch([
    tournament(50, start),
    ...Array.from({ length: 106 }, (_, i) => subscription(i + 1)),
  ]);
  const vapid = await vapidKeys();
  vi.mocked(Date.now).mockReturnValue(now + 60_000);
  expect(deadline).toBeLessThan(next);
  const fetcher = vi.fn<typeof fetch>(async () => {
    if (fetcher.mock.calls.length === 100) vi.mocked(Date.now).mockReturnValue(deadline);
    return new Response(null, { status: 201 });
  });
  vi.stubGlobal("fetch", fetcher);
  await runCron(now, vapid);
  expect(fetcher).toHaveBeenCalledTimes(100);
  expect(await progress()).toEqual([["push-50", 100, null]]);
  vi.mocked(Date.now).mockReturnValue(next);
  await runCron(next, vapid);
  expect(fetcher).toHaveBeenCalledTimes(106);
  expect(await progress()).toEqual([["push-50", 106, next]]);
  expect(new Set(fetcher.mock.calls.map(([url]) => url)).size).toBe(106);
});

test("切れた購読と 10 回失敗した購読を消し、成功で失敗回数を戻す", async () => {
  await env.DB.batch([
    tournament(50, start),
    subscription(1),
    subscription(2),
    subscription(3, 1, 0, 9),
    subscription(4, 1, 0, 2),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(
    async (url) =>
      new Response(null, {
        status: { "1": 410, "2": 503, "3": 503, "4": 201 }[String(url).slice(-1)] ?? 400,
      }),
  );
  expect(await sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline })).toEqual({
    tournaments: 1,
    sent: 1,
    gone: 1,
    failed: 2,
  });
  expect(await check()).toEqual([
    [2, 1],
    [4, 0],
  ]);
});

test("毎時は片付けだけ、5 分ごとは鍵があるときだけ送り、ログに購読の値を入れない", async () => {
  await env.DB.batch([
    tournament(50, start),
    subscription(1),
    subscription(2, 1, 0, 0, now - 180 * day - 1),
  ]);
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", fetcher);
  const vapid = await vapidKeys();
  const run = (cron: string, enabled: boolean) =>
    worker.scheduled(createScheduledController({ scheduledTime: now, cron }), {
      ...env,
      WEEKLY_TOURNAMENTS: "closed",
      ...(enabled
        ? { VAPID_PUBLIC_KEY: vapid.publicKey, VAPID_PRIVATE_KEY: vapid.privateKey }
        : {}),
    });
  await run("*/5 * * * *", false);
  expect(fetcher).not.toHaveBeenCalled();
  expect(await check()).toEqual([
    [1, 0],
    [2, 0],
  ]);
  expect(log).toHaveBeenCalledWith("tournament push: off");
  await run("*/5 * * * *", true);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(await check()).toEqual([
    [1, 0],
    [2, 0],
  ]);
  await run("23 * * * *", true);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(await check()).toEqual([[1, 0]]);
  expect(log).toHaveBeenCalledWith("tournament push", {
    tournaments: 1,
    sent: 2,
    gone: 0,
    failed: 0,
  });
  const logged = JSON.stringify(log.mock.calls);
  expect(
    [p256dh, auth, vapid.publicKey, vapid.privateKey, "fcm.googleapis.com"].every(
      (value) => !logged.includes(value),
    ),
  ).toBe(true);
});

function runCron(scheduledTime: number, vapid: Awaited<ReturnType<typeof vapidKeys>>) {
  return worker.scheduled(createScheduledController({ scheduledTime, cron: "*/5 * * * *" }), {
    ...env,
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
  });
}

test("VAPID の組が合わなければ送らず、失敗を記録する", async () => {
  await env.DB.batch([tournament(50, start), subscription(1, 1, 0, 9)]);
  const vapid = await vapidKeys();
  const wrong = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  await expect(runCron(now, { ...vapid, privateKey: wrong.privateKey })).rejects.toThrow(
    "Tournament push failed",
  );
  expect(fetcher).not.toHaveBeenCalled();
  expect(await check()).toEqual([[1, 9]]);
  expect(await progress()).toEqual([]);
  expect(JSON.stringify(error.mock.calls)).toContain("tournament_push_failed");
});

test("全件 403 なら最後まで試し、失敗回数や既存の進捗を変えない", async () => {
  await env.DB.batch([
    tournament(50, start),
    env.DB.prepare(
      "INSERT INTO tournament_pushes (tournament_id, last_subscription_id) VALUES ('push-50', 1)",
    ),
    ...Array.from({ length: 8 }, (_, i) => subscription(i + 2, 1, 0, 9, now, 2)),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 403 }));
  await expect(sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline })).rejects.toThrow(
    "Tournament push run had no successful results",
  );
  expect(fetcher).toHaveBeenCalledTimes(8);
  expect(await progress()).toEqual([["push-50", 1, null]]);
  expect(
    await env.DB.prepare(
      "SELECT fail_count, rejected_count FROM push_subscriptions ORDER BY id",
    ).raw(),
  ).toEqual(Array.from({ length: 8 }, () => [9, 2]));
});

test("先頭のページが全件 403 でも、後続で成功すれば全ページの結果を書く", async () => {
  await env.DB.batch([
    tournament(50, start),
    ...Array.from({ length: 101 }, (_, i) => subscription(i + 1)),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(async (url) => {
    if (!String(url).endsWith("/101")) return new Response(null, { status: 403 });
    expect(await progress()).toEqual([]);
    expect(
      await env.DB.prepare("SELECT SUM(rejected_count) FROM push_subscriptions").first(),
    ).toEqual({
      "SUM(rejected_count)": 0,
    });
    return new Response(null, { status: 201 });
  });
  expect(await sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline })).toMatchObject({
    sent: 1,
    failed: 100,
  });
  expect(fetcher).toHaveBeenCalledTimes(101);
  expect(await progress()).toEqual([["push-50", 101, now]]);
  expect(
    await env.DB.prepare(
      "SELECT rejected_count FROM push_subscriptions WHERE id <= 100 ORDER BY id",
    ).raw(),
  ).toEqual(Array.from({ length: 100 }, () => [1]));
});

test("購読がなければ送信せず大会を完了にする", async () => {
  await tournament(50, start).run();
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>();
  await sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline });
  expect(fetcher).not.toHaveBeenCalled();
  expect(await progress()).toEqual([["push-50", 0, now]]);
});

test("配信に成功した実行では 403 を数えて 3 回目で消す", async () => {
  await env.DB.batch([
    tournament(50, start),
    ...Array.from({ length: 6 }, (_, i) => subscription(i + 1)),
    subscription(7, 1, 0, 0, now, 1),
    subscription(8, 1, 0, 0, now, 2),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(
    async (url) => new Response(null, { status: String(url).endsWith("/1") ? 201 : 403 }),
  );
  expect(await sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline })).toMatchObject({
    sent: 1,
    failed: 7,
  });
  expect(await progress()).toEqual([["push-50", 8, now]]);
  expect(
    await env.DB.prepare("SELECT id, rejected_count FROM push_subscriptions WHERE id >= 7").raw(),
  ).toEqual([[7, 2]]);
});

test("期限より遅れて起動した Cron は送らない", async () => {
  await env.DB.batch([tournament(50, start), subscription(1)]);
  const fetcher = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", fetcher);
  vi.mocked(Date.now).mockReturnValue(deadline);
  await runCron(now, await vapidKeys());
  expect(fetcher).not.toHaveBeenCalled();
  expect(await progress()).toEqual([]);
});

test("実行の上限まで送り、残りを次の回に回す", async () => {
  await env.DB.batch([
    tournament(50, start),
    ...Array.from({ length: MAX_SENDS_PER_RUN + 1 }, (_, i) => subscription(i + 1)),
  ]);
  const vapid = await vapidKeys();
  const fetcher = vi.fn<typeof fetch>(async () => new Response(null, { status: 201 }));
  await sendTournamentStarts(env.DB, now, { vapid, fetcher, deadline });
  expect(fetcher).toHaveBeenCalledTimes(MAX_SENDS_PER_RUN);
  expect(await progress()).toEqual([["push-50", MAX_SENDS_PER_RUN, null]]);
  vi.mocked(Date.now).mockReturnValue(next);
  await sendTournamentStarts(env.DB, next, {
    vapid,
    fetcher,
    deadline: next + TOURNAMENT_PUSH_BUDGET_MS,
  });
  expect(fetcher).toHaveBeenCalledTimes(MAX_SENDS_PER_RUN + 1);
  expect(await progress()).toEqual([["push-50", MAX_SENDS_PER_RUN + 1, next]]);
});
