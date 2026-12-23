import type { EndSessionInput, GameRoomRpc } from "@tetraboard/realtime-api";
import type { RequestEvent } from "@sveltejs/kit";
import { env, withEnv } from "cloudflare:workers";
import { assert, expect, test, vi } from "vitest";
import { handle } from "../../../hooks.server";
import { GET as readSession } from "../../../routes/api/session/+server";
import { POST as merge, DELETE as discard } from "../../../routes/api/account/merge/+server";
import {
  POST as startLink,
  DELETE as unlink,
} from "../../../routes/api/account/login-methods/[provider]/+server";
import { POST as logout } from "../../../routes/api/session/logout/+server";
import { POST as startRoute } from "../../../routes/api/auth/[provider]/+server";
import { GET as callbackRoute } from "../../../routes/api/auth/callback/[provider]/+server";
import { load as loadLayout } from "../../../routes/(app)/+layout.server";
import {
  createGuest,
  hashSessionToken,
  LOGIN_SESSION_MAX_AGE_MS,
  resolveSession,
  SESSION_LIFETIME_MS,
} from "../account/session";
import { readCookie } from "../account/cookie";
import { LEGACY_GUEST_COOKIE } from "../account/legacy-guest";
import { readLogin, roomReturnTo, safeReturnTo } from "./flow";
import type { SessionSockets } from "./end-session";
import { callback, logout as endLogin, startLogin } from "./http";
import { beginLink } from "./link";
import { completeLogin } from "./login";
import { canMerge, discardGuest, mergeGuest } from "./merge";
import { tallyStatements } from "@tetraboard/match-tallies";
import { hasSession } from "@tetraboard/account-deletion";
import { loginProviders } from "./providers";
import type { UsageDataPoint, UsageDataset } from "@tetraboard/usage-events";

const db = env.DB;
const origin = "https://example.com";
const startPath = "/api/auth/google";
const callbackPath = "/api/auth/callback/google";
const mergePath = "/api/account/merge";
const logoutPath = "/api/session/logout";
const settings = { GOOGLE_CLIENT_ID: "test-client", GOOGLE_CLIENT_SECRET: "test-secret" };
const otherSettings = {
  DISCORD_CLIENT_ID: "discord-client",
  DISCORD_CLIENT_SECRET: "discord-secret",
  X_CLIENT_ID: "x-client",
  X_CLIENT_SECRET: "x-secret",
};
const allowLogin = { limit: async () => ({ success: true }) };
const now = Date.now();

function cookiePair(cookie: string) {
  return cookie.split(";")[0]!;
}

function responseCookie(response: Response, name: string) {
  return cookiePair(
    response.headers.getSetCookie().find((cookie) => cookie.startsWith(`__Host-${name}=`))!,
  );
}

function request(path = "/", cookie = "", method = "GET") {
  return new Request(origin + path, { method, headers: { Cookie: cookie, Origin: origin } });
}

function guest() {
  return createGuest(db, request(), now);
}

function fakeGoogle(sub: string, response?: Response) {
  const fakeFetch = vi.fn<typeof fetch>(async () => {
    if (response) return response;
    const claims = {
      iss: "https://accounts.google.com",
      aud: settings.GOOGLE_CLIENT_ID,
      exp: now / 1000 + 3600,
      sub,
    };
    return Response.json({
      id_token: `header.${btoa(JSON.stringify(claims)).replace(/=+$/, "")}.signature`,
    });
  });
  return { provider: loginProviders(settings, fakeFetch)[0]!, fakeFetch };
}

async function flow(provider = fakeGoogle("test-subject").provider, returnTo = "/?after=login") {
  return startLogin(
    new Request(origin + startPath, {
      method: "POST",
      body: new URLSearchParams({ returnTo }),
    }),
    provider,
  );
}

async function login(
  subject: string,
  previous = "",
  usage?: UsageDataset,
  sockets?: SessionSockets,
) {
  const { provider } = fakeGoogle(subject);
  const start = await flow(provider);
  const state = new URL(start.headers.get("Location")!).searchParams.get("state");
  const incoming = request(
    `${callbackPath}?state=${state}&code=test-code`,
    [previous, responseCookie(start, "login")].filter(Boolean).join("; "),
  );
  const { session } = await resolveSession(db, incoming, now);
  return callback(db, incoming, session, provider.id, provider, allowLogin, now, usage, sockets);
}

async function runRoute<Event extends RequestEvent>(
  incoming: Request,
  handler: (event: Event) => Response | Promise<Response>,
  config?: typeof env,
) {
  const url = new URL(incoming.url);
  const event = {
    request: incoming,
    url,
    locals: {},
    params: { provider: url.pathname.split("/").at(-1) },
  } as RequestEvent;
  const run = () => handle({ event, resolve: async (next) => handler(next as Event) });
  return config ? (withEnv(config, run) as Promise<Response>) : run();
}

test("開始の 303 で認可要求と手続きの Cookie を出す", async () => {
  const incoming = new Request(origin + startPath, {
    method: "POST",
    headers: { Origin: origin },
    body: new URLSearchParams({ returnTo: "/rooms/a.b?view=1" }),
  });
  const response = await runRoute(incoming, startRoute, { ...env, ...settings });
  expect(response.status).toBe(303);
  const location = new URL(response.headers.get("Location")!);
  expect(location.origin + location.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  const cookie = responseCookie(response, "login");
  const decoded = readLogin(request(callbackPath, cookie), "google")!;
  expect(decoded.returnTo).toBe("/rooms/a.b?view=1");
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(decoded.codeVerifier)),
  );
  const challenge = btoa(String.fromCharCode(...digest))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
  expect(Object.fromEntries(location.searchParams)).toEqual({
    response_type: "code",
    client_id: settings.GOOGLE_CLIENT_ID,
    redirect_uri: origin + callbackPath,
    scope: "openid",
    state: decoded.state,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  });
  expect(decoded.state).toMatch(/^[a-f0-9]{64}$/);
  expect(decoded.codeVerifier).toMatch(/^[a-f0-9]{64}$/);
  expect(response.headers.getSetCookie()).toEqual([
    `${cookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600; Secure`,
  ]);
});

test.each([{}, { GOOGLE_CLIENT_ID: "test-client" }, { GOOGLE_CLIENT_SECRET: "test-secret" }])(
  "設定がそろわなければ開始は 404（%j）",
  async (config) => {
    const response = await startLogin(request(startPath, "", "POST"), loginProviders(config)[0]);
    expect(response.status).toBe(404);
  },
);

test.each([
  ["discord", { DISCORD_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "" }],
  ["discord", { DISCORD_CLIENT_ID: "" }],
  ["discord", { DISCORD_CLIENT_SECRET: "" }],
  ["x", { X_CLIENT_ID: "", X_CLIENT_SECRET: "" }],
  ["x", { X_CLIENT_ID: "" }],
  ["x", { X_CLIENT_SECRET: "" }],
] as const)("%s の設定がそろわなければ開始は 404（%j）", async (provider, missing) => {
  const response = await runRoute(request(`/api/auth/${provider}`, "", "POST"), startRoute, {
    ...env,
    ...otherSettings,
    ...missing,
  });
  expect(response.status).toBe(404);
});

test("ログイン画面に渡す手段は設定がそろったものだけを順に返す", async () => {
  const event = { locals: { session: null }, setHeaders: () => {} } as unknown as Parameters<
    typeof loadLayout
  >[0];
  const config = { ...env, ...settings, ...otherSettings };
  const all = await withEnv(config, () => loadLayout(event));
  expect(all).toMatchObject({ availableProviders: ["google", "x", "discord"] });
  const incomplete = await withEnv({ ...config, X_CLIENT_ID: "", DISCORD_CLIENT_SECRET: "" }, () =>
    loadLayout(event),
  );
  expect(incomplete).toMatchObject({ availableProviders: ["google"] });
});

test.each([
  ["discord", { id: "1234567890123456789" }],
  ["x", { data: { id: "1234567890123456789" } }],
] as const)("%s のコールバックでログインできる", async (provider, user) => {
  const limit = vi.fn<RateLimit["limit"]>(allowLogin.limit);
  const config = { ...env, ...otherSettings, LOGIN_RATE_LIMITER: { limit } };
  const start = await runRoute(
    new Request(`${origin}/api/auth/${provider}`, {
      method: "POST",
      headers: { Origin: origin },
      body: new URLSearchParams({ returnTo: "/?after=login" }),
    }),
    startRoute,
    config,
  );
  expect(start.status).toBe(303);
  const state = new URL(start.headers.get("Location")!).searchParams.get("state");
  const incoming = request(
    `/api/auth/callback/${provider}?state=${state}&code=test-code`,
    responseCookie(start, "login"),
  );
  incoming.headers.set("CF-Connecting-IP", "192.0.2.10");
  const fakeFetch = vi.fn<typeof fetch>(async (url, init) => {
    const outgoing = new Request(url, init);
    return outgoing.method === "POST"
      ? Response.json({ access_token: "test-token" })
      : Response.json(user);
  });
  vi.stubGlobal("fetch", fakeFetch);
  try {
    const result = await runRoute(incoming, callbackRoute, config);
    expect(result.status).toBe(303);
    expect(result.headers.get("Location")).toBe("/?after=login");
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "login:192.0.2.10" });
    expect(fakeFetch).toHaveBeenCalledTimes(2);
    const cookie = responseCookie(result, "session");
    const session = await runRoute(request("/api/session", cookie), readSession);
    expect(await session.json()).toEqual({
      account: { id: expect.any(String), providers: [provider] },
    });
  } finally {
    vi.unstubAllGlobals();
  }
});

test("制限を超えたコールバックはプロバイダーを呼ばず手続きの Cookie を消す", async () => {
  const { provider, fakeFetch } = fakeGoogle("test-subject");
  const start = await flow(provider);
  const state = new URL(start.headers.get("Location")!).searchParams.get("state");
  const incoming = request(
    `${callbackPath}?state=${state}&code=test-code`,
    responseCookie(start, "login"),
  );
  incoming.headers.set("CF-Connecting-IP", "192.0.2.11");
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: false }));
  const result = await callback(db, incoming, null, provider.id, provider, { limit }, now);
  expect(result.status).toBe(303);
  expect(result.headers.get("Location")).toBe("/login?error=rate_limited&provider=google");
  expect(result.headers.getSetCookie()).toEqual([
    "__Host-login=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
  ]);
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "login:192.0.2.11" });
  expect(fakeFetch).not.toHaveBeenCalled();
});

test.each(["//example.net", "/\\example.net", "/\t/example.net", "https://example.net", null])(
  "外部への戻り先をホームにする（%j）",
  (path) => {
    expect(safeReturnTo(path)).toBe("/");
  },
);

test.each([
  ["/rooms/jyxedzgcnr", "/rooms/jyxedzgcnr"],
  ["/rooms/jyxedzgcnr?view=1", null],
  ["/rooms/jyxedzgcnr/x", null],
  ["/rooms/not-a-room", null],
  ["/settings", null],
  ["https://evil.example/rooms/jyxedzgcnr", null],
  ["//evil.example/rooms/jyxedzgcnr", null],
  [undefined, null],
])("引き継ぎのあとの戻り先は、同じサイトのルームのパスだけ受ける（%j）", (path, expected) => {
  expect(roomReturnTo(path)).toBe(expected);
});

test.each([
  ["キャンセル", "cancelled"],
  ["Cookie なし", "expired"],
  ["Cookie が期限切れ", "expired"],
  ["Cookie の形が違う", "expired"],
  ["手段が違う", "expired"],
  ["state が違う", "expired"],
  ["code がない", "failed"],
  ["トークンの窓口の失敗", "failed"],
])("%s ではログインせず手続きの Cookie を消す", async (scenario, reason) => {
  const { provider, fakeFetch } = fakeGoogle("test-subject", new Response(null, { status: 502 }));
  const start = await flow(provider);
  const state = new URL(start.headers.get("Location")!).searchParams.get("state")!;
  const params = new URLSearchParams({ state, code: "test-code" });
  let cookie = responseCookie(start, "login");
  if (scenario === "キャンセル") params.set("error", "access_denied");
  if (scenario === "Cookie なし" || scenario === "Cookie が期限切れ") cookie = "";
  if (scenario === "Cookie の形が違う") cookie = "__Host-login=bad";
  if (scenario === "手段が違う") cookie = cookie.replace("=google.", "=discord.");
  if (scenario === "state が違う") params.set("state", "wrong");
  if (scenario === "code がない") params.delete("code");
  const limit = vi.fn<RateLimit["limit"]>(allowLogin.limit);
  const result = await callback(
    db,
    request(`${callbackPath}?${params}`, cookie),
    null,
    "google",
    provider,
    { limit },
    now,
  );
  expect(result.status).toBe(303);
  expect(result.headers.get("Location")).toBe(`/login?error=${reason}&provider=google`);
  expect(result.headers.get("Cache-Control")).toBe("no-store");
  expect(result.headers.getSetCookie()).toEqual([
    "__Host-login=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
  ]);
  expect(fakeFetch).toHaveBeenCalledTimes(scenario === "トークンの窓口の失敗" ? 1 : 0);
  expect(limit).toHaveBeenCalledTimes(scenario === "トークンの窓口の失敗" ? 1 : 0);
});

test("ゲストは同じ ID のまま昇格し、ログインの資格が 30 日ずつ延びる", async () => {
  const before = await guest();
  const oldCookie = cookiePair(before.setCookie);
  expect(await (await runRoute(request("/api/session", oldCookie), readSession)).json()).toEqual({
    account: { id: before.accountId, providers: [] },
  });
  const result = await login("first-login", oldCookie);
  expect(result.headers.get("Location")).toBe("/?after=login");
  const fresh = responseCookie(result, "session");
  expect(fresh).not.toBe(oldCookie);
  expect(await (await runRoute(request("/api/session", fresh), readSession)).json()).toEqual({
    account: { id: before.accountId, providers: ["google"] },
  });
  expect((await resolveSession(db, request("/", oldCookie), now)).session).toBeNull();
  const day = 86_400_000;
  const renewed = await resolveSession(db, request("/", fresh), now + day + 1);
  expect(renewed.session).toMatchObject({ accountId: before.accountId, suspension: null });
  expect(renewed.setCookie).toContain("Max-Age=2592000;");
  const row = await db
    .prepare("SELECT expires_at, max_age_ms FROM sessions WHERE account_id = ?")
    .bind(before.accountId)
    .first();
  expect(row).toEqual({
    expires_at: now + day + 1 + LOGIN_SESSION_MAX_AGE_MS,
    max_age_ms: LOGIN_SESSION_MAX_AGE_MS,
  });
});

test("ログインの結果（新しい登録、ゲストからの登録、既存の人）を ID なしで数える", async () => {
  const points: UsageDataPoint[] = [];
  const usage = { writeDataPoint: (point: UsageDataPoint) => void points.push(point) };
  await login("usage-new", "", usage);
  const source = await guest();
  await login("usage-guest", cookiePair(source.setCookie), usage);
  await login("usage-new", "", usage);
  expect(points.map(({ blobs }) => blobs)).toEqual([
    ["login", "", "google", "new"],
    ["login", "", "google", "guest"],
    ["login", "", "google", "existing"],
  ]);
  expect(JSON.stringify(points)).not.toContain(source.accountId);
});

test("断ったログインは数えず、計測に失敗してもログインできる", async () => {
  const points: UsageDataPoint[] = [];
  const member = await login("usage-member", "", {
    writeDataPoint: (point) => void points.push(point),
  });
  const memberCookie = responseCookie(member, "session");
  const refused = await login("usage-other", memberCookie, {
    writeDataPoint: (point) => void points.push(point),
  });
  expect(refused.headers.get("Location")).toBe("/login?error=signed_in&provider=google");
  expect(points).toHaveLength(1);

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const result = await login("usage-failure", "", {
      writeDataPoint() {
        throw new Error("write failed");
      },
    });
    expect(result.headers.get("Location")).toBe("/?after=login");
    expect(responseCookie(result, "session")).toMatch(/^__Host-session=/);
  } finally {
    log.mockRestore();
  }
});

async function existingLogin(subject: string) {
  const memberResponse = await login(subject);
  const memberCookie = responseCookie(memberResponse, "session");
  const member = (await resolveSession(db, request("/", memberCookie), now)).session!;
  const source = await guest();
  const guestCookie = cookiePair(source.setCookie);
  const result = await login(subject, guestCookie);
  return {
    member,
    source,
    guestCookie,
    result,
    sessionCookie: responseCookie(result, "session"),
    mergeCookie: responseCookie(result, "guest-merge"),
  };
}

test("ルームから来て既にあるアカウントに入ると、確かめの画面にルームを渡す", async () => {
  await login("merge-room-subject");
  const source = await guest();
  const { provider } = fakeGoogle("merge-room-subject");
  for (const [returnTo, location] of [
    ["/rooms/jyxedzgcnr", "/login/merge?returnTo=%2Frooms%2Fjyxedzgcnr"],
    ["/settings", "/login/merge"],
  ]) {
    const start = await flow(provider, returnTo);
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    const incoming = request(
      `${callbackPath}?state=${state}&code=test-code`,
      [cookiePair(source.setCookie), responseCookie(start, "login")].join("; "),
    );
    const { session } = await resolveSession(db, incoming, now);
    const result = await callback(db, incoming, session, provider.id, provider, allowLogin, now);
    expect(result.headers.get("Location")).toBe(location);
  }
});

test("統合すると移し先が記録され、ゲストのアカウントと資格が消える", async () => {
  const { member, source, guestCookie, result, sessionCookie, mergeCookie } =
    await existingLogin("merge-subject");
  await db
    .prepare(
      `
    INSERT INTO account_favorite_games VALUES
      (?1, 'shogi', 1), (?1, 'gomoku', 2), (?2, 'shogi', 3)
  `,
    )
    .bind(source.accountId, member.accountId)
    .run();
  expect(result.headers.get("Location")).toBe("/login/merge");
  expect(result.headers.getSetCookie()).toContain(
    `${mergeCookie}; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600; Secure`,
  );
  expect((await resolveSession(db, request("/", guestCookie), now)).session?.accountId).toBe(
    source.accountId,
  );
  const incoming = request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST");
  await db
    .prepare(`
    INSERT INTO notifications (account_id, kind, tournament_id, created_at, rank, tied, units, games, entrants)
    VALUES (?1, 'tournament', 'only-source', 1, 2, 0, 12, 1, 3),
      (?1, 'tournament', 'shared', 2, 2, 0, 12, 1, 3),
      (?2, 'tournament', 'shared', 3, 1, 0, 24, 1, 3)
  `)
    .bind(source.accountId, member.accountId)
    .run();
  expect(await canMerge(db, incoming, member, now)).toBe(true);
  const response = await runRoute(incoming, merge);
  expect(response.status).toBe(204);
  expect(response.headers.getSetCookie().at(-1)).toContain("__Host-guest-merge=;");
  expect(
    await db
      .prepare("SELECT target_account_id FROM account_merges WHERE source_account_id = ?")
      .bind(source.accountId)
      .first("target_account_id"),
  ).toBe(member.accountId);
  expect(
    await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(source.accountId).first(),
  ).toBeNull();
  // 期限は「引き継がない」の時刻になるので、そのあとの時刻で確かめる。
  expect((await resolveSession(db, request("/", guestCookie), Date.now())).session).toBeNull();
  expect((await resolveSession(db, request("/", sessionCookie), now)).session).toEqual({
    ...member,
    tokenHash: await hashSessionToken(readCookie(request("/", sessionCookie), "session")!),
  });
  const { results: favorites } = await db
    .prepare(
      `
    SELECT account_id, game_id, created_at FROM account_favorite_games
    WHERE account_id IN (?, ?) ORDER BY game_id
  `,
    )
    .bind(source.accountId, member.accountId)
    .all();
  expect(favorites).toEqual([
    { account_id: member.accountId, game_id: "gomoku", created_at: 2 },
    { account_id: member.accountId, game_id: "shogi", created_at: 3 },
  ]);
  expect(
    await db
      .prepare(`
    SELECT account_id, tournament_id, rank FROM notifications WHERE account_id IN (?, ?)
    ORDER BY tournament_id
  `)
      .bind(source.accountId, member.accountId)
      .raw(),
  ).toEqual([
    [member.accountId, "only-source", 2],
    [member.accountId, "shared", 1],
  ]);
  expect((await runRoute(incoming, merge)).status).toBe(409);
});

test("統合元と統合先が同じ局にいると、小さい席だけで集計し直す", async () => {
  const { member, source, sessionCookie, mergeCookie } = await existingLogin("merge-tallies");
  await db.batch([
    db.prepare(`
      INSERT INTO matches (id, public_id, game_id, rules_version, settings, seat_count, started_at, ended_at, outcome_detail)
      VALUES ('merge-tally-match', 'merge-tally-match', 'four-shogi', 1, '{}', 2, 0, 1, '{}')
    `),
    db
      .prepare(`
      INSERT INTO match_players (match_id, seat, kind, account_id, rank, ended_at, knockouts)
      VALUES ('merge-tally-match', 0, 'human', ?1, 2, 1, 1),
             ('merge-tally-match', 1, 'human', ?2, 1, 1, 3)
    `)
      .bind(source.accountId, member.accountId),
    ...tallyStatements("all").map((sql) => db.prepare(sql)),
  ]);
  const tallies = () =>
    db
      .prepare(`
    SELECT account_id, matches, wins, knockouts FROM match_tallies
    WHERE account_id IN (?1, ?2) AND period = 'all' AND game_id = 'four-shogi'
  `)
      .bind(source.accountId, member.accountId)
      .all();
  expect((await tallies()).results).toHaveLength(2);
  const incoming = request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST");
  expect((await mergeGuest(db, incoming, member, now)).status).toBe(204);
  expect((await tallies()).results).toEqual([
    { account_id: member.accountId, matches: 1, wins: 0, knockouts: 1 },
  ]);
});

test("候補の確認後に統合の条件を外れると、お気に入りもゲストもそのまま残す", async () => {
  const { member, source, sessionCookie, mergeCookie } = await existingLogin("merge-race");
  await db
    .prepare("INSERT INTO account_favorite_games VALUES (?, 'shogi', 0)")
    .bind(source.accountId)
    .run();
  const incoming = request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST");
  expect(await canMerge(db, incoming, member, now)).toBe(true);
  const racingDb = {
    prepare: db.prepare.bind(db),
    async batch<T>(statements: D1PreparedStatement[]) {
      await db
        .prepare("INSERT INTO account_merges VALUES (?, ?, ?)")
        .bind(source.accountId, member.accountId, now)
        .run();
      return db.batch<T>(statements);
    },
  } as D1Database;
  expect((await mergeGuest(racingDb, incoming, member, now)).status).toBe(409);
  expect(
    await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(source.accountId).first("id"),
  ).toBe(source.accountId);
  const { results } = await db
    .prepare(
      `
    SELECT account_id FROM account_favorite_games WHERE account_id IN (?, ?)
  `,
    )
    .bind(source.accountId, member.accountId)
    .all();
  expect(results).toEqual([{ account_id: source.accountId }]);
});

test("片方の資格だけ、または期限切れの候補では統合できない", async () => {
  const { member, source, sessionCookie, mergeCookie } = await existingLogin("merge-credentials");
  for (const cookie of [sessionCookie, mergeCookie]) {
    const response = await runRoute(request(mergePath, cookie, "POST"), merge);
    expect(response.status).toBe(409);
    expect(response.headers.getSetCookie().at(-1)).toContain("Max-Age=0");
  }
  const incoming = request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST");
  await db
    .prepare("UPDATE sessions SET expires_at = ? WHERE account_id = ?")
    .bind(now, source.accountId)
    .run();
  expect(await canMerge(db, incoming, member, now)).toBe(false);
  expect((await runRoute(incoming, merge)).status).toBe(409);
  expect(
    await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(source.accountId).first("id"),
  ).toBe(source.accountId);
});

test("引き継がないと、ゲストのアカウントを残してその資格だけを消す", async () => {
  const { member, source, guestCookie, sessionCookie, mergeCookie } =
    await existingLogin("discard-subject");
  await db
    .prepare("INSERT INTO account_favorite_games VALUES (?, 'shogi', 0)")
    .bind(source.accountId)
    .run();
  const response = await runRoute(
    request(mergePath, `${sessionCookie}; ${mergeCookie}`, "DELETE"),
    discard,
  );
  expect(response.status).toBe(204);
  expect(response.headers.getSetCookie().at(-1)).toContain("__Host-guest-merge=;");
  expect(
    await db.prepare("SELECT id FROM accounts WHERE id = ?").bind(source.accountId).first("id"),
  ).toBe(source.accountId);
  expect(
    await db
      .prepare("SELECT 1 FROM account_merges WHERE source_account_id = ?")
      .bind(source.accountId)
      .first(),
  ).toBeNull();
  // 期限は「引き継がない」の時刻になるので、そのあとの時刻で確かめる。
  expect((await resolveSession(db, request("/", guestCookie), Date.now())).session).toBeNull();
  expect((await resolveSession(db, request("/", sessionCookie), now)).session).toEqual({
    ...member,
    tokenHash: await hashSessionToken(readCookie(request("/", sessionCookie), "session")!),
  });
  const { results } = await db
    .prepare(
      `
    SELECT account_id FROM account_favorite_games WHERE account_id IN (?, ?)
  `,
    )
    .bind(source.accountId, member.accountId)
    .all();
  expect(results).toEqual([{ account_id: source.accountId }]);
});

test("引き継がないと、ゲストの資格の行は期限を今にして残り、どの確かめでも使えない", async () => {
  const { member, source, guestCookie, sessionCookie, mergeCookie } =
    await existingLogin("discard-expired");
  const guestHash = await hashSessionToken(readCookie(request("/", guestCookie), "session")!);
  const endSession = vi.fn<(input: EndSessionInput) => Promise<void>>(async () => {});
  await db.batch([
    db
      .prepare(
        `INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES ('discard-room', 'reversi', 'ルーム', '{}', 'playing', '[]', ?, 0, 0, 0)`,
      )
      .bind(source.accountId),
    db.prepare("INSERT INTO open_room_seats VALUES ('discard-room', ?)").bind(source.accountId),
  ]);
  const background: Promise<void>[] = [];
  const before = Date.now();
  const response = await discardGuest(
    db,
    request(mergePath, `${sessionCookie}; ${mergeCookie}`, "DELETE"),
    before,
    {
      rooms: { getByName: () => ({ endSession }) },
      queues: { getByName: () => ({ endSession }) },
      tournaments: env.TOURNAMENT_QUEUE,
      waitUntil: (work) => background.push(work),
    },
  );
  await Promise.all(background);
  await db.batch([
    db.prepare("DELETE FROM open_room_seats WHERE room_id = 'discard-room'"),
    db.prepare("DELETE FROM open_rooms WHERE room_id = 'discard-room'"),
  ]);

  // 画面の動きは今までどおり（204 と統合の候補の Cookie を消す）。
  expect(response.status).toBe(204);
  expect(response.headers.getSetCookie().at(-1)).toContain("__Host-guest-merge=;");
  // ログアウトと同じく、そのセッションの接続を閉じる。
  const input: EndSessionInput = { playerId: source.accountId, session: guestHash };
  expect(endSession.mock.calls).toEqual([[input], [input]]);
  // 行は残り、期限は今になる。
  expect(
    await db
      .prepare("SELECT expires_at FROM sessions WHERE token_hash = ?")
      .bind(guestHash)
      .first("expires_at"),
  ).toBe(before);

  const after = before + 1;
  // 本人の確認では本人なしで、Cookie を消す。
  const resolved = await resolveSession(db, request("/", guestCookie), after);
  expect(resolved.session).toBeNull();
  expect(resolved.setCookie).toContain("Max-Age=0");
  // 統合の候補にならない。
  const mergeRequest = request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST");
  expect(await canMerge(db, mergeRequest, member, after)).toBe(false);
  expect((await mergeGuest(db, mergeRequest, member, after)).status).toBe(409);
  // 退会の確かめ（hasSession）でも有効と見なさない。
  expect(
    await db
      .prepare(`SELECT ${hasSession} AS valid`)
      .bind(source.accountId, after, guestHash)
      .first("valid"),
  ).toBe(0);
  // 昇格の文も期限を確かめるので、本人の確認を通さずに渡しても、ゲストは昇格しない。
  const guestToken = readCookie(request("/", guestCookie), "session")!;
  const promoted = await completeLogin({
    db,
    request: request(callbackPath, guestCookie),
    session: { accountId: source.accountId, tokenHash: guestHash, suspension: null },
    token: guestToken,
    provider: "google",
    subject: "discard-expired-new",
    returnTo: "/",
    now: after,
  });
  expect(promoted.location).toBe("/login?error=signed_in&provider=google");
  expect(
    await db
      .prepare("SELECT 1 FROM account_identities WHERE account_id = ?")
      .bind(source.accountId)
      .first(),
  ).toBeNull();
});

test("ログイン中は未登録の本人 ID を断り、同じ本人または登録済みの別の本人なら資格を作り直す", async () => {
  const first = responseCookie(await login("first-member"), "session");
  const other = responseCookie(await login("other-member"), "session");
  const current = (await resolveSession(db, request("/", first), now)).session;
  const target = (await resolveSession(db, request("/", other), now)).session;
  assert(current && target);
  const rejected = await login("unregistered-member", first);
  expect(rejected.headers.get("Location")).toBe("/login?error=signed_in&provider=google");
  expect((await resolveSession(db, request("/", first), now)).session).toEqual(current);
  const renewed = responseCookie(await login("first-member", first), "session");
  expect((await resolveSession(db, request("/", first), now)).session).toBeNull();
  expect((await resolveSession(db, request("/", renewed), now)).session).toEqual({
    ...current,
    tokenHash: await hashSessionToken(readCookie(request("/", renewed), "session")!),
  });
  const switched = responseCookie(await login("other-member", renewed), "session");
  expect((await resolveSession(db, request("/", renewed), now)).session).toBeNull();
  expect((await resolveSession(db, request("/", switched), now)).session).toEqual({
    ...target,
    tokenHash: await hashSessionToken(readCookie(request("/", switched), "session")!),
  });
});

test.each(["同じ本人 ID が別のアカウントに登録", "同じゲストが別の手段で昇格"])(
  "昇格直前に %s した場合",
  async (scenario) => {
    const source = await guest();
    const sourceRequest = request("/", cookiePair(source.setCookie));
    const subject = `collision-${scenario}`;
    const sameSubject = scenario.startsWith("同じ本人");
    const winner = sameSubject ? await guest() : source;
    let firstBatch = true;
    const racingDb = {
      prepare: db.prepare.bind(db),
      async batch<T>(statements: D1PreparedStatement[]) {
        if (firstBatch) {
          firstBatch = false;
          await db
            .prepare(
              "INSERT INTO account_identities (provider, subject, account_id, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(sameSubject ? "google" : "discord", subject, winner.accountId, now)
            .run();
        }
        return db.batch<T>(statements);
      },
    } as D1Database;
    const result = await completeLogin({
      db: racingDb,
      request: sourceRequest,
      session: { accountId: source.accountId, tokenHash: "test-session", suspension: null },
      token: readCookie(sourceRequest, "session"),
      provider: "google",
      subject,
      returnTo: "/",
      now,
    });
    expect(result.location).toBe(
      sameSubject ? "/login/merge" : "/login?error=signed_in&provider=google",
    );
    const row = await db
      .prepare("SELECT max_age_ms FROM sessions WHERE account_id = ?")
      .bind(source.accountId)
      .all();
    expect(row.results).toEqual([{ max_age_ms: SESSION_LIFETIME_MS }]);
    expect((await resolveSession(db, sourceRequest, now)).session?.accountId).toBe(
      source.accountId,
    );
  },
);

async function adoptGuestViaRoute() {
  const source = await guest();
  const legacyCookie = cookiePair(source.setCookie).replace("__Host-session", LEGACY_GUEST_COOKIE);
  const adopted = await runRoute(request("/api/session", legacyCookie), readSession);
  expect(await adopted.json()).toMatchObject({ account: { id: source.accountId } });
  return { source, legacyCookie, adoptedCookie: responseCookie(adopted, "session") };
}

test("付け替えた会員がログアウトすると旧版の Cookie だけでは戻れない", async () => {
  const { source, legacyCookie, adoptedCookie } = await adoptGuestViaRoute();
  await db
    .prepare("INSERT INTO account_identities VALUES ('google', ?, ?, ?)")
    .bind("legacy-logout", source.accountId, now)
    .run();
  const response = await runRoute(
    request(logoutPath, `${adoptedCookie}; ${legacyCookie}`, "POST"),
    logout,
  );
  expect(response.status).toBe(204);
  expect(
    response.headers.getSetCookie().some((cookie) => cookie.startsWith(LEGACY_GUEST_COOKIE + "=")),
  ).toBe(false);
  const retry = await runRoute(request("/api/session", legacyCookie), readSession);
  expect(await retry.json()).toEqual({ account: null });
  expect(retry.headers.getSetCookie()).toEqual([]);
});

test.each([
  ["破棄", "DELETE", discard],
  ["統合", "POST", merge],
] as const)(
  "付け替えたゲストを%sすると旧版の Cookie だけでは戻れない",
  async (action, method, handler) => {
    const { source, legacyCookie, adoptedCookie } = await adoptGuestViaRoute();
    const subject = `legacy-${method}`;
    await login(subject);
    const result = await login(subject, adoptedCookie);
    const sessionCookie = responseCookie(result, "session");
    const mergeCookie = responseCookie(result, "guest-merge");
    const response = await runRoute(
      request(mergePath, `${sessionCookie}; ${mergeCookie}; ${legacyCookie}`, method),
      handler,
    );
    expect(response.status).toBe(204);
    const legacyToken = legacyCookie.slice(LEGACY_GUEST_COOKIE.length + 1);
    const legacyRow = await db
      .prepare("SELECT account_id, expires_at FROM sessions WHERE token_hash = ?")
      .bind(await hashSessionToken(legacyToken))
      .first<{ account_id: string; expires_at: number }>();
    expect(
      legacyRow && { accountId: legacyRow.account_id, expired: legacyRow.expires_at <= Date.now() },
    ).toEqual(action === "破棄" ? { accountId: source.accountId, expired: true } : null);
    const retry = await runRoute(request("/api/session", legacyCookie), readSession);
    expect(await retry.json()).toEqual({ account: null });
    expect(retry.headers.getSetCookie()).toEqual([]);
  },
);

test("本人なしは 204、ゲストはログアウトできず、ログイン中は資格と Cookie を消す", async () => {
  expect((await runRoute(request(logoutPath, "", "POST"), logout)).status).toBe(204);
  expect(await (await runRoute(request("/api/session"), readSession)).json()).toEqual({
    account: null,
  });
  const source = await guest();
  const guestCookie = cookiePair(source.setCookie);
  expect((await runRoute(request(logoutPath, guestCookie, "POST"), logout)).status).toBe(403);
  expect((await resolveSession(db, request("/", guestCookie), now)).session?.accountId).toBe(
    source.accountId,
  );
  const memberCookie = responseCookie(await login("logout-subject"), "session");
  const response = await runRoute(request(logoutPath, memberCookie, "POST"), logout);
  expect(response.status).toBe(204);
  expect(
    response.headers.getSetCookie().some((cookie) => cookie.startsWith("__Host-session=;")),
  ).toBe(true);
  expect((await resolveSession(db, request("/", memberCookie), now)).session).toBeNull();
});

test.each([
  ["logout", false],
  ["logout", true],
  ["promotion", false],
  ["promotion", true],
] as const)(
  "ログアウトまたはゲストの昇格で席のあるルームと待ち行列へ知らせる（%s、RPC 失敗=%s）",
  async (action, reject) => {
    const subject = `session-sockets-${action}-${reject}`;
    const cookie =
      action === "promotion"
        ? cookiePair((await guest()).setCookie)
        : responseCookie(await login(subject), "session");
    const incoming = request(logoutPath, cookie, "POST");
    const { session } = await resolveSession(db, incoming, now);
    assert(session);
    const { accountId, tokenHash } = session;
    const openRoom = crypto.randomUUID();
    const ratedRoom = crypto.randomUUID();
    await db.batch([
      db
        .prepare(
          `INSERT INTO open_rooms
      (room_id, game_id, name, settings, status, seats, host_id, open_seats, listed, updated_at)
      VALUES (?, 'reversi', 'ルーム', '{}', 'waiting', '[]', ?, 0, 0, 0)`,
        )
        .bind(openRoom, accountId),
      db.prepare("INSERT INTO open_room_seats VALUES (?, ?)").bind(openRoom, accountId),
      db.prepare("INSERT INTO rated_entries VALUES (?, 'shogi', ?, 0)").bind(accountId, ratedRoom),
    ]);

    const gate = Promise.withResolvers<void>();
    const remainingSessions: unknown[] = [];
    const finish = async () => {
      remainingSessions.push(
        await db.prepare("SELECT 1 FROM sessions WHERE token_hash = ?").bind(tokenHash).first(),
      );
      await gate.promise;
      if (reject) throw new Error("RPC failed");
    };
    const endRoomSession = vi.fn<(input: EndSessionInput) => Promise<void>>(finish);
    const endQueueSession = vi.fn<(input: EndSessionInput) => Promise<void>>(finish);
    const room = { endSession: endRoomSession, isPlaying: vi.fn<GameRoomRpc["isPlaying"]>() };
    const rooms = { getByName: vi.fn<(name: string) => typeof room>(() => room) };
    const queues = {
      getByName: vi.fn<(name: string) => { endSession: typeof endQueueSession }>(() => ({
        endSession: endQueueSession,
      })),
    };
    const background: Promise<void>[] = [];
    const sockets = {
      rooms,
      queues,
      tournaments: env.TOURNAMENT_QUEUE,
      waitUntil: (work: Promise<void>) => {
        background.push(work);
      },
    };
    const response =
      action === "promotion"
        ? await login(subject, cookie, undefined, sockets)
        : await endLogin(db, incoming, session, sockets);
    gate.resolve();
    await Promise.all(background);

    const promoted = action === "promotion";
    expect(response.status).toBe(promoted ? 303 : 204);
    expect(response.headers.get("Location")).toBe(promoted ? "/?after=login" : null);
    const nextCookie = responseCookie(response, "session");
    const next = (await resolveSession(db, request("/", nextCookie), now)).session;
    expect(next?.accountId).toBe(promoted ? accountId : undefined);
    expect(next?.tokenHash).not.toBe(tokenHash);
    expect(rooms.getByName.mock.calls).toEqual([[openRoom], [ratedRoom]].toSorted());
    expect(queues.getByName).toHaveBeenCalledExactlyOnceWith("rated");
    const input: EndSessionInput =
      action === "promotion"
        ? { playerId: accountId, session: tokenHash, reason: "session_changed" }
        : { playerId: accountId, session: tokenHash };
    expect(endRoomSession.mock.calls).toEqual([[input], [input]]);
    expect(endQueueSession).toHaveBeenCalledExactlyOnceWith(input);
    expect(room.isPlaying).not.toHaveBeenCalled();
    expect(remainingSessions).toEqual([null, null, null]);
  },
);

test.each(["playing", "waiting", "no-seats", "rpc-error", "timeout", "no-check"] as const)(
  "ログアウトの前に対局中の席を確かめる（%s）",
  async (scenario) => {
    const cookie = responseCookie(await login(`logout-check-${scenario}`), "session");
    const { session } = await resolveSession(db, request("/", cookie), now);
    assert(session);
    const roomId = crypto.randomUUID();
    if (scenario !== "no-seats") {
      await db
        .prepare("INSERT INTO rated_entries VALUES (?, 'reversi', ?, 0)")
        .bind(session.accountId, roomId)
        .run();
    }
    const checked = Promise.withResolvers<void>();
    const finishCheck = Promise.withResolvers<boolean>();
    const isPlaying = vi.fn<GameRoomRpc["isPlaying"]>(async () => {
      checked.resolve();
      if (scenario === "rpc-error") throw new Error("RPC failed");
      return scenario === "timeout" ? finishCheck.promise : scenario === "playing";
    });
    const endSession = vi.fn<GameRoomRpc["endSession"]>(async () => {});
    const background: Promise<void>[] = [];
    const check = scenario !== "no-check";
    const incoming = new Request(origin + logoutPath, {
      method: "POST",
      headers: { Cookie: cookie, "Content-Type": "application/json" },
      body: JSON.stringify(check ? { check: true } : {}),
    });

    if (scenario === "timeout") vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      const response = endLogin(db, incoming, session, {
        rooms: { getByName: () => ({ isPlaying, endSession }) },
        queues: { getByName: () => ({ endSession }) },
        tournaments: env.TOURNAMENT_QUEUE,
        waitUntil: (work) => {
          background.push(work);
        },
      });
      if (scenario === "timeout") {
        await checked.promise;
        await vi.advanceTimersByTimeAsync(1500);
      }
      const result = await response;
      expect(result.headers.get("Cache-Control")).toBe("no-store");
      const playing = scenario === "playing";
      expect(result.status).toBe(playing ? 409 : 204);
      expect(await result.text()).toBe(
        playing ? JSON.stringify({ error: { code: "playing" } }) : "",
      );
      const current = await resolveSession(db, request("/", cookie), now);
      expect(current.session).toEqual(playing ? session : null);
      expect(isPlaying.mock.calls).toEqual(
        check && scenario !== "no-seats" ? [[{ playerId: session.accountId }]] : [],
      );
      await Promise.all(background);
      expect(endSession).toHaveBeenCalledTimes(playing ? 0 : scenario === "no-seats" ? 1 : 2);
    } finally {
      finishCheck.resolve(true);
      vi.useRealTimers();
    }
  },
);

test("既存のログインアカウントで入り直すと接続の終了を通知しない", async () => {
  const subject = "existing-login-sockets";
  const cookie = responseCookie(await login(subject), "session");
  const waitUntil = vi.fn<SessionSockets["waitUntil"]>();
  const response = await login(subject, cookie, undefined, {
    rooms: env.GAME_ROOM,
    queues: env.MATCH_QUEUE,
    tournaments: env.TOURNAMENT_QUEUE,
    waitUntil,
  });
  expect(response.headers.get("Location")).toBe("/?after=login");
  expect(waitUntil).not.toHaveBeenCalled();
});

test.each([
  [startPath, "POST"],
  [logoutPath, "POST"],
  [mergePath, "POST"],
  [mergePath, "DELETE"],
])("別 Origin の %s (%s) は拒む", async (path, method) => {
  const resolve = vi.fn<() => Promise<Response>>();
  const incoming = new Request(origin + path, {
    method,
    headers: { Origin: "https://example.net" },
  });
  expect((await runRoute(incoming, resolve)).status).toBe(403);
  expect(resolve).not.toHaveBeenCalled();
});

// now はファイルを読み込んだときの時刻なので、期限はテストが動くまでに過ぎないよう時間単位で離す。
const HOUR = 3_600_000;
test.each([
  { from: 3 * HOUR, to: undefined, keep: "guest" },
  { from: 3 * HOUR, to: 2 * HOUR, keep: "guest" },
  { from: 2 * HOUR, to: 3 * HOUR, keep: "member" },
  { from: null, to: 3 * HOUR, keep: "guest" },
  { from: 3 * HOUR, to: null, keep: "member" },
  { from: -1, to: undefined, keep: "none" },
] as const)("統合で期限の遅い利用停止を残す ($from, $to)", async ({ from, to, keep }) => {
  const { member, source, sessionCookie, mergeCookie } = await existingLogin(crypto.randomUUID());
  const stop = db.prepare("INSERT INTO account_suspensions VALUES (?, ?, ?, ?, 'admin')");
  await stop.bind(source.accountId, "spam", now - 100, from === null ? null : now + from).run();
  if (to !== undefined) {
    await stop.bind(member.accountId, "harassment", now - 100, to === null ? null : now + to).run();
  }
  const response = await runRoute(
    request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST"),
    merge,
  );
  expect(response.status).toBe(204);
  const { session } = await resolveSession(db, request("/", sessionCookie), now);
  const end = keep === "guest" ? from : to;
  expect(session?.suspension).toEqual(
    keep === "none"
      ? null
      : {
          reason: keep === "guest" ? "spam" : "harassment",
          endsAt: end == null ? null : now + end,
        },
  );
  expect(
    await db
      .prepare("SELECT 1 FROM account_suspensions WHERE account_id = ?")
      .bind(source.accountId)
      .first(),
  ).toBeNull();
});

test.each([false, true])(
  "統合先に組があるか（%s）に従いゲストの組を引き継ぐ",
  async (hasChoice) => {
    const { member, source, sessionCookie, mergeCookie } = await existingLogin(
      `merge-appearance-${hasChoice}`,
    );
    const insert = db.prepare("INSERT INTO appearance_choices VALUES (?, 'shogi', ?, ?)");
    await insert.bind(source.accountId, "clear", 1).run();
    if (hasChoice) await insert.bind(member.accountId, "standard", 2).run();

    const response = await runRoute(
      request(mergePath, `${sessionCookie}; ${mergeCookie}`, "POST"),
      merge,
    );
    expect(response.status).toBe(204);
    const { results } = await db
      .prepare("SELECT * FROM appearance_choices WHERE account_id IN (?, ?)")
      .bind(source.accountId, member.accountId)
      .all();
    expect(results).toEqual([
      {
        account_id: member.accountId,
        family: "shogi",
        choice: hasChoice ? "standard" : "clear",
        updated_at: hasChoice ? 2 : 1,
      },
    ]);
  },
);

const methodsPath = "/api/account/login-methods";
const methodConfig = {
  ...env,
  ...settings,
  ...otherSettings,
  LOGIN_METHOD_RATE_LIMITER: allowLogin,
};

async function memberForMethods(subject: string) {
  const cookie = responseCookie(await login(subject), "session");
  const { session } = await resolveSession(db, request("/", cookie), now);
  assert(session);
  return { cookie, session };
}

async function addIdentity(accountId: string, provider: string, subject: string) {
  await db
    .prepare(
      "INSERT INTO account_identities (provider, subject, account_id, created_at) VALUES (?, ?, ?, ?)",
    )
    .bind(provider, subject, accountId, now)
    .run();
}

test.each(["linked", "in_use", "duplicate"] as const)(
  "ログイン方法の追加の結果は %s",
  async (expected) => {
    const { cookie, session } = await memberForMethods(`method-member-${expected}`);
    const discordSubject = `discord-${expected}`;
    const other = expected === "in_use" ? await memberForMethods("method-other") : null;
    if (other) await addIdentity(other.session.accountId, "discord", discordSubject);
    if (expected === "duplicate") await addIdentity(session.accountId, "discord", "456");

    const start = await runRoute(
      request(`${methodsPath}/discord`, cookie, "POST"),
      startLink,
      methodConfig,
    );
    expect(start.status).toBe(303);
    expect(start.headers.getSetCookie()[0]).toContain("; Max-Age=600; Secure");
    const url = new URL(start.headers.get("Location")!);
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const subject = vi.fn<() => Promise<string>>(async () => discordSubject);
    const provider = {
      ...loginProviders(otherSettings).find(({ id }) => id === "discord")!,
      subject,
    };
    const limit = vi.fn<RateLimit["limit"]>(allowLogin.limit);
    const usage = { writeDataPoint: vi.fn<UsageDataset["writeDataPoint"]>() };
    const result = await callback(
      db,
      request(
        `/api/auth/callback/discord?state=${url.searchParams.get("state")}&code=test`,
        `${cookie}; ${responseCookie(start, "link")}`,
      ),
      session,
      "discord",
      provider,
      { limit },
      now,
      usage,
    );
    expect(result.status).toBe(303);
    expect(result.headers.get("Location")).toBe(
      `/settings/account?link=${expected}&provider=discord`,
    );
    expect(result.headers.getSetCookie()).toEqual([
      "__Host-link=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    ]);
    expect(limit).toHaveBeenCalledExactlyOnceWith({ key: "login:unknown" });
    expect(subject).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        code: "test",
        codeVerifier: expect.stringMatching(/^[0-9a-f]{64}$/),
      }),
    );
    expect(usage.writeDataPoint).not.toHaveBeenCalled();
    expect((await resolveSession(db, request("/", cookie), now)).session).toEqual(session);
    const rows = await db
      .prepare(
        "SELECT account_id, subject FROM account_identities WHERE provider = 'discord' AND account_id = ?",
      )
      .bind(other?.session.accountId ?? session.accountId)
      .all();
    expect(rows.results).toEqual([
      {
        account_id: other?.session.accountId ?? session.accountId,
        subject: expected === "duplicate" ? "456" : discordSubject,
      },
    ]);
    expect(
      await db
        .prepare(
          "SELECT 1 FROM account_merges WHERE source_account_id = ? OR source_account_id = ?",
        )
        .bind(session.accountId, other?.session.accountId ?? session.accountId)
        .first(),
    ).toBeNull();
  },
);

test.each(["state", "cookie", "session", "deleted", "rate", "login", "link"] as const)(
  "追加のコールバックで %s を判定する",
  async (scenario) => {
    const { cookie, session } = await memberForMethods(`method-flow-${scenario}`);
    const { provider, fakeFetch } = fakeGoogle(
      scenario === "deleted" ? "fresh-method" : `method-flow-${scenario}`,
    );
    const method = scenario === "deleted" ? { ...provider, id: "discord" as const } : provider;
    const loginStart = await flow(provider);
    const linkStart = await beginLink(request(), method, session);
    const loginCookie = responseCookie(loginStart, "login");
    const linkCookie = responseCookie(linkStart, "link");
    const start = scenario === "login" ? loginStart : linkStart;
    const state =
      scenario === "state"
        ? "wrong"
        : new URL(start.headers.get("Location")!).searchParams.get("state");
    const incoming = request(
      `/api/auth/callback/${method.id}?state=${state}&code=test`,
      [cookie, loginCookie, scenario === "cookie" ? "" : linkCookie].filter(Boolean).join("; "),
    );
    const current = scenario === "session" ? { ...session, tokenHash: "another-session" } : session;
    if (scenario === "deleted") {
      await db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(session.tokenHash).run();
    }
    const limiter = scenario === "rate" ? { limit: async () => ({ success: false }) } : allowLogin;
    const result = await callback(db, incoming, current, method.id, method, limiter, now);
    const expected = {
      state: "/login?error=expired&provider=google",
      cookie: "/login?error=expired&provider=google",
      session: "/settings/account?link=expired&provider=google",
      deleted: "/settings/account?link=expired&provider=discord",
      rate: "/settings/account?link=rate_limited&provider=google",
      login: "/?after=login",
      link: "/settings/account?link=linked&provider=google",
    };
    expect(result.headers.get("Location")).toBe(expected[scenario]);
    const loginFlow = scenario === "state" || scenario === "cookie" || scenario === "login";
    const cookies = result.headers.getSetCookie();
    expect(cookies[0]).toContain(loginFlow ? "__Host-login=;" : "__Host-link=;");
    expect(cookies.join(" ")).not.toContain(loginFlow ? "__Host-link=" : "__Host-login=");
    expect(fakeFetch).toHaveBeenCalledTimes(
      ["deleted", "login", "link"].includes(scenario) ? 1 : 0,
    );
  },
);

async function discordRows(...accountIds: string[]) {
  const rows = await db
    .prepare(
      `SELECT account_id FROM account_identities WHERE provider = 'discord' AND account_id IN (${accountIds.map(() => "?").join(", ")})`,
    )
    .bind(...accountIds)
    .all();
  return rows.results;
}

test.each(["logout", "switch"] as const)(
  "足すのを始めたあとの %s では、hooks の本当のセッションで戻っても手段を足さない",
  async (scenario) => {
    const { cookie, session } = await memberForMethods(`method-after-${scenario}`);
    const start = await runRoute(
      request(`${methodsPath}/discord`, cookie, "POST"),
      startLink,
      methodConfig,
    );
    const state = new URL(start.headers.get("Location")!).searchParams.get("state");
    // logout はログアウトしてから、switch は同じブラウザでもうある別のアカウントにログインし直してから戻る。
    const other = await memberForMethods(`method-after-other-${scenario}`);
    const switched =
      scenario === "switch"
        ? responseCookie(await login(`method-after-other-${scenario}`, cookie), "session")
        : null;
    const loggedOut =
      scenario === "logout" ? await runRoute(request(logoutPath, cookie, "POST"), logout) : null;
    expect(loggedOut?.status ?? 204).toBe(204);
    const current = switched ?? cookie;
    expect((await resolveSession(db, request("/", current), now)).session?.accountId).toBe(
      scenario === "switch" ? other.session.accountId : undefined,
    );
    const providerFetch = vi.fn<typeof fetch>(async () => {
      throw new Error("プロバイダーを呼ばない");
    });
    vi.stubGlobal("fetch", providerFetch);
    try {
      const result = await runRoute(
        request(
          `/api/auth/callback/discord?state=${state}&code=test`,
          `${current}; ${responseCookie(start, "link")}`,
        ),
        callbackRoute,
        { ...methodConfig, LOGIN_RATE_LIMITER: allowLogin },
      );
      expect(result.status).toBe(303);
      expect(result.headers.get("Location")).toBe(
        "/settings/account?link=expired&provider=discord",
      );
      expect(result.headers.getSetCookie()).toContain(
        "__Host-link=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
      );
      expect(providerFetch).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(await discordRows(session.accountId, other.session.accountId)).toEqual([]);
  },
);

test("ほかのオリジンからの足す・外すは断り、手続きの Cookie を出さず、行も消さない", async () => {
  const { cookie, session } = await memberForMethods("method-cross-origin");
  await addIdentity(session.accountId, "discord", "cross-origin-discord");
  for (const method of ["POST", "DELETE"] as const) {
    const incoming = new Request(`${origin}${methodsPath}/discord`, {
      method,
      headers: { Cookie: cookie, Origin: "https://attacker.example" },
    });
    const result = await runRoute(incoming, method === "POST" ? startLink : unlink, methodConfig);
    expect(result.status).toBe(403);
    expect(result.headers.getSetCookie().join(" ")).not.toContain("link=");
  }
  expect(await discordRows(session.accountId)).toEqual([{ account_id: session.accountId }]);
});

test("追加と解除は同じアカウントの回数制限を使う", async () => {
  const { cookie, session } = await memberForMethods("method-limit");
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: false }));
  const config = { ...methodConfig, LOGIN_METHOD_RATE_LIMITER: { limit } };
  const start = await runRoute(
    request(`${methodsPath}/discord`, cookie, "POST"),
    startLink,
    config,
  );
  expect(start.headers.get("Location")).toBe(
    "/settings/account?link=rate_limited&provider=discord",
  );
  const remove = await runRoute(request(`${methodsPath}/google`, cookie, "DELETE"), unlink, config);
  expect(remove.status).toBe(429);
  expect(await remove.json()).toEqual({ error: { code: "rate_limited" } });
  expect(limit.mock.calls).toEqual(
    Array.from({ length: 2 }, () => [{ key: `login-method:${session.accountId}` }]),
  );
});

test("本人なしとゲストはログイン方法を変更できない", async () => {
  const path = `${methodsPath}/discord`;
  const start = await runRoute(request(path, "", "POST"), startLink, methodConfig);
  expect(start.status).toBe(303);
  expect(start.headers.get("Location")).toBe("/login?returnTo=%2Fsettings%2Faccount");
  expect((await runRoute(request(path, "", "DELETE"), unlink, methodConfig)).status).toBe(401);
  const guestCookie = cookiePair((await guest()).setCookie);
  for (const [method, handler] of [
    ["POST", startLink],
    ["DELETE", unlink],
  ] as const) {
    const result = await runRoute(request(path, guestCookie, method), handler, methodConfig);
    expect(result.status).toBe(403);
    expect(await result.json()).toEqual({ error: { code: "login_required" } });
  }
});

test("同時に外してもログイン方法が 1 つ残る", async () => {
  const { cookie, session } = await memberForMethods("method-concurrent");
  await addIdentity(session.accountId, "discord", "concurrent-discord");
  const results = await Promise.all(
    ["google", "discord"].map((provider) =>
      runRoute(request(`${methodsPath}/${provider}`, cookie, "DELETE"), unlink, methodConfig),
    ),
  );
  expect(results.map(({ status }) => status).toSorted()).toEqual([204, 409]);
  const rejected = results.find(({ status }) => status === 409)!;
  expect(await rejected.json()).toEqual({ error: { code: "last_method" } });
  const remaining = await db
    .prepare("SELECT provider FROM account_identities WHERE account_id = ?")
    .bind(session.accountId)
    .all();
  expect(remaining.results).toHaveLength(1);
  expect((await resolveSession(db, request("/", cookie), now)).session).toEqual(session);
});

test("利用停止中は追加を始められるが外せない", async () => {
  const { cookie, session } = await memberForMethods("method-suspended");
  await addIdentity(session.accountId, "discord", "suspended-discord");
  await db
    .prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, NULL, 'admin')")
    .bind(session.accountId)
    .run();
  const start = await runRoute(
    request(`${methodsPath}/x`, cookie, "POST"),
    startLink,
    methodConfig,
  );
  expect(start.status).toBe(303);
  expect(start.headers.getSetCookie()[0]).toContain("__Host-link=");
  const result = await runRoute(
    request(`${methodsPath}/discord`, cookie, "DELETE"),
    unlink,
    methodConfig,
  );
  expect(result.status).toBe(403);
  expect(await result.json()).toEqual({ error: { code: "account_suspended" } });
  expect(
    await db
      .prepare(
        "SELECT subject FROM account_identities WHERE account_id = ? AND provider = 'discord'",
      )
      .bind(session.accountId)
      .first("subject"),
  ).toBe("suspended-discord");
});
