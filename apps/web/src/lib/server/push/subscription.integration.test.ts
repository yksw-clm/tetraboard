import { env, withEnv } from "cloudflare:workers";
import type { RequestEvent } from "@sveltejs/kit";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { handle } from "../../../hooks.server";
import { DELETE, PUT } from "../../../routes/api/push/subscription/+server";

import { createGuest } from "../account/session";

const origin = "https://next.tetraboard.net";
const endpoint = "https://fcm.googleapis.com/wp/example";
const replacement = "https://web.push.apple.com/replacement";
const keys = {
  p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
};
const games = { "four-shogi": true, "four-reversi": false };
const off = { "four-shogi": false, "four-reversi": false };
const valid = { endpoint, keys, games };

let guest: Awaited<ReturnType<typeof createGuest>>;

function setup(enabled = true, max = 20) {
  const counts = new Map<string, number>();
  const limit = vi.fn<RateLimit["limit"]>(async ({ key }) => {
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    return { success: count <= max };
  });
  function send(body: unknown, method = "PUT", from = origin, signedIn = true) {
    const url = new URL("/api/push/subscription", origin);
    const request = new Request(url, {
      method,
      headers: {
        Origin: from,
        ...(signedIn ? { Cookie: guest.setCookie.split(";")[0]! } : {}),
        "Content-Type": "application/json",
        "CF-Connecting-IP": "192.0.2.1",
      },
      body: JSON.stringify(body),
    });
    const event = { url, request, locals: {}, route: { id: url.pathname } } as RequestEvent;
    return withEnv(
      { ...env, VAPID_PUBLIC_KEY: enabled ? keys.p256dh : undefined, PUSH_RATE_LIMITER: { limit } },
      () =>
        handle({
          event,
          resolve: async () =>
            (method === "DELETE" ? DELETE : PUT)(event as Parameters<typeof PUT>[0]),
        }),
    ) as Promise<Response>;
  }
  return { limit, send };
}

const row = () => env.DB.prepare("SELECT * FROM push_subscriptions").first();

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM push_subscriptions").run();
  guest = await createGuest(env.DB, new Request(origin), Date.now());
});
afterEach(() => vi.restoreAllMocks());

test("PUT と DELETE は Origin の検査を通り、鍵がなければ 404", async () => {
  const { send, limit } = setup();
  for (const method of ["PUT", "DELETE"]) {
    const response = await send(valid, method, "https://example.test");
    expect(response.status).toBe(403);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect((await setup(false).send(valid, method)).status).toBe(404);
  }
  expect(limit).not.toHaveBeenCalled();
});

test("接続元を数え、無効な要求でも 429 と Retry-After を返す", async () => {
  const { send, limit } = setup(true, 1);
  expect((await send({})).status).toBe(400);
  const response = await send(valid);
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ error: { code: "push_limit" } });
  expect(limit).toHaveBeenLastCalledWith({ key: "push:192.0.2.1" });
});

test("送り先・鍵・設定・体の大きさを検査する", async () => {
  const { send } = setup();
  for (const input of [
    ...[
      "http://fcm.googleapis.com/x",
      "https://fcm.googleapis.com:443/x",
      "https://user@fcm.googleapis.com/x",
      "https://evilpush.apple.com/x",
      "https://127.0.0.1/x",
      "https://[::1]/x",
      "",
      "invalid",
      endpoint.padEnd(1025, "x"),
    ].map((url) => ({ ...valid, endpoint: url })),
    { ...valid, replaces: "https://example.test/x" },
    { ...valid, keys: { ...keys, p256dh: "A" + keys.p256dh.slice(1) } },
    { ...valid, keys: { ...keys, auth: "wrong" } },
    { ...valid, games: { "four-shogi": true } },
    { ...valid, unused: "x".repeat(4096) },
  ]) {
    const response = await send(input);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: { code: "invalid_request" } });
  }
  expect(await row()).toBeNull();
});

test("購読を作り、更新し、両方オフまたは DELETE で消す", async () => {
  const { send } = setup();
  const log = vi.spyOn(console, "log");
  const error = vi.spyOn(console, "error");
  const response = await send(valid);
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.json()).toEqual({ games });
  expect(await row()).toMatchObject({
    endpoint,
    ...keys,
    four_shogi: 1,
    four_reversi: 0,
    fail_count: 0,
    owner_id: guest.accountId,
  });
  await env.DB.prepare("UPDATE push_subscriptions SET fail_count = 5").run();
  expect((await send({ ...valid, games: { ...games, "four-reversi": true } })).status).toBe(200);
  expect(await row()).toMatchObject({ four_shogi: 1, four_reversi: 1, fail_count: 0 });
  expect(await (await send({ ...valid, games: off })).json()).toEqual({ games: off });
  expect(await row()).toBeNull();
  await send(valid);
  for (let attempt = 0; attempt < 2; attempt++) {
    expect((await send({ endpoint }, "DELETE")).status).toBe(204);
    expect(await row()).toBeNull();
  }
  expect(log).not.toHaveBeenCalled();
  expect(error).not.toHaveBeenCalled();
});

test("games なしで新規作成せず、既存の購読は時刻と送り先を更新する", async () => {
  const { send } = setup();
  expect(await (await send({ endpoint, keys })).json()).toEqual({ games: off });
  expect(await row()).toBeNull();
  await send(valid);
  await env.DB.prepare("UPDATE push_subscriptions SET seen_at = 0").run();
  const saved = await row();
  expect(await (await send({ endpoint, keys })).json()).toEqual({ games });
  expect(Number((await row())?.seen_at)).toBeGreaterThan(0);
  expect(
    await (
      await send({ endpoint: replacement, replaces: endpoint, keys }, "PUT", origin, false)
    ).json(),
  ).toEqual({
    games,
  });
  expect(await row()).toMatchObject({ id: saved?.id, endpoint: replacement });
  await send({ ...valid, replaces: replacement });
  expect(await row()).toMatchObject({ endpoint });
  expect(
    await env.DB.prepare("SELECT COUNT(*) AS count FROM push_subscriptions").first("count"),
  ).toBe(1);
});

test("セッションなしではオンにできず、オフと削除はできる", async () => {
  const { send } = setup();
  const anonymous = (body: unknown, method = "PUT") => send(body, method, origin, false);
  expect((await anonymous(valid)).status).toBe(401);
  expect(await row()).toBeNull();
  await send({ ...valid, games: { ...games, "four-reversi": true } });
  expect(await (await anonymous(valid)).json()).toEqual({ games });
  expect((await anonymous({ ...valid, games: { ...games, "four-reversi": true } })).status).toBe(
    401,
  );
  expect(await (await anonymous({ ...valid, games: off })).json()).toEqual({ games: off });
  expect(await row()).toBeNull();
  await send(valid);
  expect((await anonymous({ endpoint }, "DELETE")).status).toBe(204);
  expect(await row()).toBeNull();
});

test("持ち主ごとの上限を超えると seen_at が最も古い購読を消す", async () => {
  const { send } = setup();
  await send(valid);
  const firstOwner = guest;
  guest = await createGuest(env.DB, new Request(origin), Date.now());
  await send({ ...valid, endpoint: replacement });
  guest = firstOwner;
  const endpoints = Array.from({ length: 5 }, (_, i) => `${endpoint}-${i}`);
  for (const url of endpoints) expect((await send({ ...valid, endpoint: url })).status).toBe(200);
  await env.DB.prepare("UPDATE push_subscriptions SET seen_at = 0 WHERE endpoint = ?")
    .bind(endpoints[0])
    .run();
  const newer = `${endpoint}-new`;
  expect((await send({ ...valid, endpoint: newer })).status).toBe(200);
  const saved = (await env.DB.prepare("SELECT endpoint FROM push_subscriptions").raw()).flat();
  expect(new Set(saved)).toEqual(new Set([replacement, ...endpoints.slice(1), newer]));
});
