import { expect, test, vi } from "vitest";
import { handleRequest } from "../src/index.ts";
import { matchesOwnerKey, ownerCookie } from "../src/owner.ts";

const origin = "https://gate.example";
const now = 1_900_000_000_000;
const key = "gate-test-passphrase-not-for-production";
const legacyHtml =
  "<!doctype html><html><head><title>旧版</title></head><body><p>旧版</p></body></html>";

function setup(stage: string | undefined, ownerKey?: string) {
  const legacy = vi.fn<(request: Request) => Response>(
    () => new Response("legacy", { headers: { "X-Legacy": "1" } }),
  );
  const web = vi.fn<(request: Request) => Response>(
    () =>
      new Response("web", {
        headers: { "Content-Security-Policy": "default-src 'self'", "X-Frame-Options": "DENY" },
      }),
  );
  const realtime = vi.fn<(request: Request) => Response>(() => new Response("realtime"));
  const limit = vi.fn<(options: { key: string }) => Promise<{ success: boolean }>>(async () => ({
    success: true,
  }));
  return {
    legacy,
    web,
    realtime,
    limit,
    fetch(path: string, init?: RequestInit, at = now) {
      return handleRequest(
        new Request(origin + path, init),
        {
          ...(stage === undefined ? {} : { GATE_STAGE: stage }),
          ...(ownerKey === undefined ? {} : { GATE_OWNER_KEY: ownerKey }),
          GATE_OWNER_RATE_LIMITER: { limit },
          GATE_UNTIL: "午前 5 時 <ごろ>",
        },
        { legacy, web, realtime },
        at,
      );
    },
  };
}

const games = ["four-reversi", "four-shogi", "reversi", "shogi", "gomoku", "four-gomoku"];
const ratedGames = ["four-reversi", "four-shogi", "reversi", "shogi"];

// docs/gatekeeper.md の表の入口を実際の要求パスで確かめる。
const reads = [
  "/",
  "/index.html",
  "/games/four-shogi/",
  "/games/gomoku/index.html",
  "/games/four-shogi/rules",
  "/how-to-play",
  "/terms",
  "/privacy",
  "/posts",
  "/posts/12",
  "/account",
  "/account/matches/match-id",
  "/matches/match-id",
  "/players/player-id",
  "/users/@player",
  "/users/%40player",
  "/updates",
  "/updates/release-1",
  "/sitemap.xml",
  "/sitemap-posts.xml",
  "/robots.txt",
  "/assets/script.js",
  "/four-shogi/formations/board.png",
  "/favicon.ico",
  "/apple-touch-icon.png",
  "/api/healthz",
  "/api/account/session",
  "/api/account/legal",
  "/api/lobby/game-ratings",
  "/api/lobby/matches",
  "/api/lobby/rooms?limit=1",
  "/api/posts",
  "/api/posts/12",
  "/api/posts/12/replies",
  "/api/announcements",
  "/api/announcements/lobby",
  "/api/announcements/notice",
  "/api/account/matches",
  "/api/account/matches/match-id",
  "/api/account/matches/match-id/replay",
  "/api/matches",
  "/api/matches/match-id",
  "/api/matches/match-id/replay",
  "/api/account/stats",
  "/api/account/four-shogi/formation-stats",
  "/api/player-profile?source=profile",
  "/api/player-profile",
  "/api/players/player-id/game-ratings",
  "/api/players/player-id/tournament-wins",
  "/api/players/player-id/matches",
  "/api/players/player-id/supporter-badge",
  "/api/avatars/avatar-id",
  ...games.flatMap((game) => [
    `/games/${game}`,
    `/games/${game}/practice`,
    `/games/${game}/posts`,
    `/api/games/${game}/posts`,
    `/api/games/${game}/rankings`,
  ]),
  ...ratedGames.map((game) => `/api/games/${game}/rankings/rating`),
];

test.each(reads)("段階 2 は %s の GET・HEAD だけを通す", async (path) => {
  const gate = setup("stage2");
  for (const method of ["GET", "HEAD"]) {
    const response = await gate.fetch(path, { method });
    expect(response.status).toBe(200);
    expect(response.headers.get("X-TetraBoard-Gate")).toBe("stage2");
    expect(response.headers.get("X-Legacy")).toBe("1");
  }
  expect((await gate.fetch(path, { method: "POST" })).status).toBe(503);
  expect((await gate.fetch(path, { headers: { Upgrade: "websocket" } })).status).toBe(503);
  expect(gate.legacy.mock.calls.map(([request]) => [request.method, request.url])).toEqual([
    ["GET", origin + path],
    ["HEAD", origin + path],
  ]);
});

test.each([
  "/api/lobby/rooms?view",
  "/api/lobby/rooms?v%69ew=cards",
  "/api/lobby/rooms?view=&view=cards",
  "/api/player-profile?source=room",
  "/api/player-profile?source=profile&source=r%6fom",
  "/api/account%2Fsession",
  "/api/%2eaccount/session",
  "/assets/a%5Cb",
  "/assets/a%252fb",
  "/assets/a//b",
  "/games//four-shogi",
  "/assets/%2e%2e%2fadmin",
  "/api/games/gomoku/rankings/rating",
  "/api/games/fake/posts",
  "/games/fake/posts",
  "/api/auth/callback/google",
  "/api/rooms/12345/ws",
  "/rooms/12345",
  "/admin",
  "/unknown",
])("段階 2 の一覧に照らして %s を断る", async (path) => {
  const gate = setup("stage2");
  expect((await gate.fetch(path)).status).toBe(503);
  expect(gate.legacy).not.toHaveBeenCalled();
});

test.each([
  "/api/rooms",
  "/api/rooms/12345/players",
  "/api/rooms/12345/registration",
  "/api/matchmaking/four-shogi/join",
  "/api/tournaments/12/entries",
  "/api/tournaments/12/queue",
  "/api/auth/sign-in/social",
  "/api/account/login-providers/link",
  "/api/account/deletion/reauth",
  "/api/account/deletion/reauth-provider",
  "/api/account/deletion/confirm",
  "/rooms",
  "/api//rooms//12345/players/",
  "/api/rooms%2f12345%5cplayers",
  "/api/%72ooms",
  "/api/rooms/%zz",
])("段階 1 は %s への POST を断る", async (path) => {
  const gate = setup("stage1");
  expect((await gate.fetch(path, { method: "POST" })).status).toBe(503);
  expect(gate.legacy).not.toHaveBeenCalled();
});

test("段階 1 は進行中の操作と昇格をそのまま旧版へ通す", async () => {
  const gate = setup("stage1");
  expect((await gate.fetch("/api/rooms", { method: "GET" })).status).toBe(200);
  expect((await gate.fetch("/api/rooms/12345/leave", { method: "POST" })).status).toBe(200);
  const { 0: client, 1: server } = new WebSocketPair();
  const upgrade = new Response(null, { status: 101, webSocket: client });
  gate.legacy.mockReturnValueOnce(upgrade);
  const response = await gate.fetch("/api/rooms/12345/ws", { headers: { Upgrade: "websocket" } });
  expect(response).toBe(upgrade);
  expect(response.headers.has("X-TetraBoard-Gate")).toBe(false);
  expect(response.webSocket).toBe(client);
  server.accept();
  server.close();
});

test.each(["maintenance", "unknown", undefined])("段階 %s で一般の要求を断る", async (stage) => {
  const gate = setup(stage);
  for (const [path, method] of [
    ["/", "GET"],
    ["/api/account/session", "HEAD"],
    ["/api/rooms", "POST"],
  ] as const) {
    const response = await gate.fetch(path, { method });
    expect(response.status).toBe(503);
    expect(response.headers.get("X-TetraBoard-Gate")).toBe("maintenance");
    expect(response.headers.get("Retry-After")).toBe("1800");
  }
  expect(gate.legacy).not.toHaveBeenCalled();
  expect(gate.web).not.toHaveBeenCalled();
});

test("503 は JSON・案 A の HTML・本文なしを返し、検索よけを付けない", async () => {
  const gate = setup("stage2");
  const json = await gate.fetch("/api/rooms", { method: "POST" });
  expect(json.status).toBe(503);
  expect(json.headers.get("Retry-After")).toBe("3600");
  expect(json.headers.get("Cache-Control")).toBe("no-store");
  expect(json.headers.has("X-Robots-Tag")).toBe(false);
  expect(json.headers.get("Content-Type")).toMatch(/^application\/json/);
  expect(await json.json()).toEqual({ error: "maintenance", message: expect.any(String) });

  const html = await gate.fetch("/login");
  expect(html.headers.get("Content-Type")).toMatch(/^text\/html/);
  expect(html.headers.get("Content-Security-Policy")).toBe(
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  );
  expect(html.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(html.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(await html.text()).toContain("終わる見込み: 午前 5 時 &lt;ごろ&gt;");
  const noEstimate = await handleRequest(
    new Request(origin + "/"),
    { GATE_OWNER_RATE_LIMITER: { limit: gate.limit } },
    { legacy: gate.legacy, web: gate.web, realtime: gate.realtime },
  );
  expect(await noEstimate.text()).not.toContain("終わる見込み");
  expect((await gate.fetch("/login", { method: "HEAD" })).body).toBeNull();
  expect((await gate.fetch("/api/unknown", { method: "HEAD" })).body).toBeNull();
  expect((await gate.fetch("/api/unknown", { headers: { Upgrade: "websocket" } })).body).toBeNull();
});

test.each(["stage1", "stage2"])("%s の帯を旧版の body の先頭に足す", async (stage) => {
  const gate = setup(stage);
  gate.legacy.mockReturnValueOnce(
    new Response(legacyHtml, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "X-Robots-Tag": "noindex",
        "X-Legacy": "1",
      },
    }),
  );
  const response = await gate.fetch("/");
  const html = await response.text();
  expect(html).toContain('<body><aside aria-label="切り替えのお知らせ"');
  expect(html).toContain("終わる見込み: 午前 5 時 &lt;ごろ&gt;");
  expect(html).toContain(
    stage === "stage1" ? "進行中の対局は続けられます。" : "ログインや対局はできません。",
  );
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
  expect(response.headers.get("X-Legacy")).toBe("1");
  expect(response.headers.get("Cache-Control")).toBe("no-store");
});

test.each([
  { method: "GET", type: "text/plain" },
  { method: "GET", status: 404 },
  { method: "GET", status: 204, body: null },
  { method: "GET", body: null },
  { method: "GET", header: { "Content-Security-Policy": "default-src 'none'" } },
  { method: "GET", header: { "Content-Encoding": "identity" } },
  {
    method: "GET",
    body: legacyHtml.replace(
      "</head>",
      '<META http-equiv="content-SECURITY-policy" content="default-src \'none\'"></head>',
    ),
  },
  {
    method: "GET",
    body: legacyHtml.replace("</head>", '<meta http-equiv="Content&#45;Security-Policy"></head>'),
  },
  { method: "HEAD", body: null },
])(
  "書き換えられない旧版の応答はそのまま通す ($method, $status, $type, $header)",
  async ({ method, status = 200, type = "text/html", header, body = legacyHtml }) => {
    const gate = setup("stage2");
    gate.legacy.mockReturnValueOnce(
      new Response(body, {
        status,
        headers: { ...header, "Content-Type": type, ETag: '"legacy"' },
      }),
    );
    const response = await gate.fetch("/", { method });
    expect(response.status).toBe(status);
    expect(response.headers.get("ETag")).toBe('"legacy"');
    expect(await response.text()).toBe(body ?? "");
  },
);

test.each([
  ["stage1", "/rooms/12345"],
  ["stage1", "/rooms/12345/"],
  ["stage1", "/games/four-shogi/practice"],
  ["stage2", "/games/reversi/practice/"],
  ["stage2", "/matches/0b7e"],
  ["stage2", "/account/matches/0b7e"],
])("%s の画面の高さぴったりの旧版の画面 %s には帯を足さない", async (stage, path) => {
  const gate = setup(stage);
  gate.legacy.mockReturnValueOnce(
    new Response(legacyHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
  );
  const response = await gate.fetch(path);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe(legacyHtml);
});

test.each(["/", "/games/four-shogi", "/posts", "/account", "/players/abc"])(
  "ロビーなどの旧版の画面 %s には帯を足す",
  async (path) => {
    const gate = setup("stage2");
    gate.legacy.mockReturnValueOnce(
      new Response(legacyHtml, { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    );
    expect(await (await gate.fetch(path)).text()).toContain("切り替えのお知らせ");
  },
);

function login(gate: ReturnType<typeof setup>, supplied = key, from = origin) {
  return gate.fetch("/_gate/owner", {
    method: "POST",
    body: new URLSearchParams({ key: supplied }),
    headers: { Origin: from, "CF-Connecting-IP": "192.0.2.7" },
  });
}

async function loginCookie(gate: ReturnType<typeof setup>): Promise<string> {
  const response = await login(gate);
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("/");
  const cookie = response.headers.get("Set-Cookie");
  expect(cookie).toMatch(
    /^__Host-tb-gate-owner=1900010800000\.[A-Za-z0-9_-]{43}; Secure; HttpOnly; SameSite=Lax; Path=\/; Max-Age=10800$/,
  );
  return cookie!.split(";")[0]!;
}

test.each([undefined, "", "x".repeat(31)])(
  "合言葉の設定なし、または 32 字未満なら閉じる (%s)",
  async (secret) => {
    const gate = setup("stage2", secret);
    expect((await gate.fetch("/_gate/owner")).status).toBe(404);
    expect((await login(gate)).status).toBe(404);
    expect(
      (await gate.fetch("/", { headers: { Cookie: await loginCookie(setup("stage2", key)) } }))
        .status,
    ).toBe(200);
    expect(gate.legacy).toHaveBeenCalledOnce();
    expect(gate.web).not.toHaveBeenCalled();
    expect(gate.limit).not.toHaveBeenCalled();
  },
);

test.each(["stage2", "maintenance"])(
  "%s の合言葉は新版へ通し、門番の Cookie だけを除く",
  async (stage) => {
    const gate = setup(stage, key);
    const cookie = await loginCookie(gate);
    const other = "tetraboard-2026.guest=old; __Host-session=new";
    const headers = { Cookie: `tetraboard-2026.guest=old; ${cookie}; __Host-session=new` };
    const web = await gate.fetch("/api/session", { headers, method: "POST", body: "unchanged" });
    expect(await web.text()).toBe("web");
    expect(web.headers.get("Content-Security-Policy")).toBe("default-src 'self'");
    expect(web.headers.get("X-Frame-Options")).toBe("DENY");
    expect(web.headers.get("X-TetraBoard-Gate")).toBe(stage);
    expect(gate.web.mock.calls[0]![0].headers.get("Cookie")).toBe(other);
    expect(await gate.web.mock.calls[0]![0].text()).toBe("unchanged");
    const ws = await gate.fetch("/ws/room", { headers: { Cookie: cookie, Upgrade: "websocket" } });
    expect(await ws.text()).toBe("realtime");
    expect(gate.realtime.mock.calls[0]![0].headers.has("Cookie")).toBe(false);
    expect(gate.realtime.mock.calls[0]![0].headers.get("Upgrade")).toBe("websocket");
    expect((await gate.fetch("/ws/a%2Fb", { headers })).status).toBe(503);
    expect(gate.legacy).not.toHaveBeenCalled();

    expect(await (await gate.fetch("/_gate/owner/leave", { headers })).text()).toContain(
      'method="post"',
    );
    const leave = await gate.fetch("/_gate/owner/leave", {
      headers: { ...headers, Origin: origin },
      method: "POST",
    });
    expect(leave.status).toBe(303);
    expect(leave.headers.get("Location")).toBe("/");
    expect(leave.headers.get("Set-Cookie")).toContain("Max-Age=0");
  },
);

test("段階 1 と未設定の段階では正しい Cookie も効かない", async () => {
  const headers = { Cookie: await loginCookie(setup("stage2", key)) };
  for (const [stage, status] of [
    ["stage1", 200],
    ["bad-stage", 503],
  ] as const) {
    const gate = setup(stage, key);
    expect((await gate.fetch("/", { headers })).status).toBe(status);
    expect((await gate.fetch("/_gate/owner", { headers })).status).toBe(404);
    expect((await gate.fetch("/_gate/other", { headers })).status).toBe(404);
    expect(gate.web).not.toHaveBeenCalled();
  }
});

test("合言葉のフォームは POST 本文だけを受け取り、1 KiB までとする", async () => {
  const gate = setup("stage2", key);
  const form = await gate.fetch("/_gate/owner?key=" + key);
  expect(form.status).toBe(200);
  expect(form.headers.get("Cache-Control")).toBe("no-store");
  expect(form.headers.get("Referrer-Policy")).toBe("no-referrer");
  expect(form.headers.has("Set-Cookie")).toBe(false);
  const html = await form.text();
  expect(html).toContain('autocomplete="off"');
  expect(html).not.toContain(key);
  const blank = await gate.fetch("/_gate/owner?key=" + key, {
    method: "POST",
    body: new URLSearchParams(),
    headers: { Origin: origin },
  });
  expect(blank.status).toBe(403);
  expect((await login(gate, "短い")).status).toBe(403);
  expect((await login(gate, key.replace("test", "fail"))).status).toBe(403);
  for (const size of [1024, 1025]) {
    const response = await gate.fetch("/_gate/owner", {
      method: "POST",
      body: new URLSearchParams({ key, padding: "a".repeat(size - key.length - 13) }),
      headers: { Origin: origin },
    });
    expect(response.status).toBe(size === 1024 ? 303 : 403);
  }
  const wrongType = await gate.fetch("/_gate/owner", {
    method: "POST",
    body: "key=" + key,
    headers: { Origin: origin },
  });
  expect(wrongType.status).toBe(403);
});

test("合言葉は Origin を見る前に接続元ごとの試行を数える", async () => {
  const gate = setup("stage2", key);
  for (let i = 0; i < 5; i++) {
    const response = await login(gate, key, "https://other.example");
    expect(response.status).toBe(403);
    expect(response.headers.has("Set-Cookie")).toBe(false);
  }
  gate.limit.mockResolvedValueOnce({ success: false });
  const response = await login(gate, key, "https://other.example");
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBe("60");
  expect(gate.limit.mock.calls).toEqual(Array.from({ length: 6 }, () => [{ key: "192.0.2.7" }]));
});

test("合言葉は固定長の SHA-256 を timingSafeEqual で比較する", async () => {
  const compare = vi.spyOn(crypto.subtle, "timingSafeEqual");
  try {
    expect(await matchesOwnerKey(key, key)).toBe(true);
    expect(await matchesOwnerKey("short", key)).toBe(false);
    expect(compare.mock.calls.map((args) => args.map((arg) => arg.byteLength))).toEqual([
      [32, 32],
      [32, 32],
    ]);
  } finally {
    compare.mockRestore();
  }
});

test("期限切れ・長すぎる期限・改ざん・重複の Cookie を断る", async () => {
  const gate = setup("maintenance", key);
  const cookie = await loginCookie(gate);
  const invalid = [
    { value: cookie, time: now + 10_800_000 },
    { value: cookie, time: now - 1 },
    { value: cookie.replace(/.$/, (c) => (c === "a" ? "b" : "a")), time: now },
    { value: cookie.replace("1900010800000", "1900010799999"), time: now },
    { value: cookie + ".", time: now },
    { value: cookie + "; " + cookie, time: now },
    { value: ownerCookie + "=nonsense", time: now },
  ];
  for (const { value, time } of invalid)
    expect((await gate.fetch("/", { headers: { Cookie: value } }, time)).status).toBe(503);
  expect(gate.web).not.toHaveBeenCalled();
});

test("旧版・新版・門番の Cookie 名は別々", () => {
  // 新版は cookie.ts が __Host- を付ける。apps/web の Cookie の呼び出し側を変えたらここも合わせる。
  const upgraded = ["__Host-session", "__Host-login", "__Host-guest-merge", ownerCookie];
  const legacy = /^(?:__Secure-)?tetraboard-2026\./;
  expect(upgraded.every((name) => !legacy.test(name))).toBe(true);
  expect(new Set(upgraded).size).toBe(upgraded.length);
});
