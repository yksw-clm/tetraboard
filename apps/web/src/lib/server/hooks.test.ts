import { json, isHttpError, type RequestEvent } from "@sveltejs/kit";
import { env, withEnv } from "cloudflare:workers";
import { expect, onTestFinished, test, vi } from "vitest";
import { handle, handleError } from "../../hooks.server";
import { load as loadTestError } from "../../routes/admin/test-error/+page.server";
import { GET as robots } from "../../routes/robots.txt/+server";
import { POST as postGuest } from "../../routes/api/session/guest/+server";
import { readCookie } from "./account/cookie";
import { LEGACY_GUEST_COOKIE } from "./account/legacy-guest";
import { hashSessionToken, SESSION_LIFETIME_MS } from "./account/session";

import { securityHeaders, strictTransportSecurity } from "./security-headers";

function runHandle(
  options: Parameters<typeof handle>[0],
  deployEnv: string | null = "staging",
  admins?: string,
) {
  return withEnv({ ...env, DEPLOY_ENV: deployEnv ?? undefined, ADMIN_ACCOUNT_IDS: admins }, () =>
    handle(options),
  ) as Promise<Response>;
}

function requestEvent(path: string, init?: RequestInit, isDataRequest = false): RequestEvent {
  const url = new URL(path, "https://next.tetraboard.net");
  return { url, request: new Request(url, init), locals: {}, isDataRequest } as RequestEvent;
}

test.each(["staging", "local"])("通常の応答の検索除外ヘッダー（%s）", async (deployEnv) => {
  const response = await runHandle(
    {
      event: requestEvent("/"),
      resolve: async () => Response.redirect("https://next.tetraboard.net/rooms", 303),
    },
    deployEnv,
  );
  expect(response.status).toBe(303);
  expect(response.headers.get("Location")).toBe("https://next.tetraboard.net/rooms");
  expect(response.headers.get("X-Robots-Tag")).toBe(
    deployEnv === "staging" ? "noindex, nofollow" : null,
  );
});

test("詳しい戦績のデータ要求を保存させない", async () => {
  const event = requestEvent("/account/stats?period=3m", {}, true);
  const response = await runHandle(
    {
      event: {
        ...event,
        request: new Request("https://next.tetraboard.net/account/stats/__data.json?period=3m"),
      },
      resolve: async () => json({ stats: {} }),
    },
    "local",
  );
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
});

async function sessionCookie(accountId: string, member: boolean, tokenDigit: string) {
  const now = Date.now();
  const token = tokenDigit.repeat(64);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, now),
    env.DB.prepare(
      "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, id, device) VALUES (?, ?, ?, ?, lower(hex(randomblob(16))), NULL)",
    ).bind(await hashSessionToken(token), accountId, now, now + SESSION_LIFETIME_MS),
    ...(member
      ? [
          env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, ?)").bind(
            accountId,
            accountId,
            now,
          ),
        ]
      : []),
  ]);
  return `__Host-session=${token}`;
}

const legacyToken = "e".repeat(64);
const legacyCookie = `${LEGACY_GUEST_COOKIE}=${legacyToken}`;
const legacyDeletion = `${LEGACY_GUEST_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Secure`;
const pastWindow = "2020-01-01T00:00Z";
const futureWindow = "2099-01-01T00:00Z";

function runLegacyHandle(options: Parameters<typeof handle>[0], end?: string) {
  return withEnv({ ...env, DEPLOY_ENV: "local", ROLLBACK_WINDOW_ENDS_AT: end }, () =>
    handle(options),
  ) as Promise<Response>;
}

async function legacySession() {
  await sessionCookie("test-legacy", false, "e");
  onTestFinished(async () => {
    await env.DB.prepare("DELETE FROM accounts WHERE id = 'test-legacy'").run();
  });
  return env.DB.prepare("SELECT expires_at FROM sessions WHERE token_hash = ?").bind(
    await hashSessionToken(legacyToken),
  );
}

test.each([
  ["設定なし", undefined],
  ["期間内", futureWindow],
  ["期間後", pastWindow],
  ["読めない設定", "invalid"],
] as const)("旧版のゲストを付け替える（%s）", async (_label, end) => {
  const old = await legacySession();
  const before = await old.first();
  const event = requestEvent("/", { headers: { Cookie: legacyCookie } });
  const routeCookie = "route=value; Path=/";
  const response = await runLegacyHandle(
    {
      event,
      resolve: async (next) => {
        expect(next.locals).toBe(event.locals);
        expect(next.locals.session?.accountId).toBe("test-legacy");
        const token = readCookie(next.request, "session");
        expect(token).toMatch(/^[0-9a-f]{64}$/);
        expect(token).not.toBe(legacyToken);
        return new Response(token, { headers: { "Set-Cookie": routeCookie } });
      },
    },
    end,
  );
  const token = await response.text();
  expect(response.headers.getSetCookie()).toEqual([
    `__Host-session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=15552000; Secure`,
    routeCookie,
  ]);
  expect(await old.first()).toEqual(before);

  const next = requestEvent("/", {
    headers: { Cookie: `__Host-session=${token}; ${legacyCookie}` },
  });
  const confirmed = await runLegacyHandle(
    { event: next, resolve: async () => new Response("ok") },
    end,
  );
  expect(next.locals.session?.accountId).toBe("test-legacy");
  expect(confirmed.headers.getSetCookie()).toEqual(end === pastWindow ? [legacyDeletion] : []);
  expect(await old.first()).toEqual(end === pastWindow ? null : before);
});

test("期間後は旧版のセッションが見つからなくても Cookie を消す", async () => {
  const event = requestEvent("/", { headers: { Cookie: legacyCookie } });
  const response = await runLegacyHandle(
    { event, resolve: async () => new Response("ok") },
    pastWindow,
  );
  expect(event.locals.session).toBeNull();
  expect(response.headers.getSetCookie()).toEqual([legacyDeletion]);
});

test.each([
  [futureWindow, []],
  [pastWindow, [legacyDeletion]],
] as const)("ログイン済みなら旧版の行を付け替えない（期間の終わり %s）", async (end, cookies) => {
  const old = await legacySession();
  const before = await old.first();
  const member = await sessionCookie("legacy-test-member", true, "f");
  onTestFinished(async () => {
    await env.DB.prepare("DELETE FROM accounts WHERE id = 'legacy-test-member'").run();
  });
  const event = requestEvent("/", { headers: { Cookie: `${member}; ${legacyCookie}` } });
  const response = await runLegacyHandle({ event, resolve: async () => new Response("ok") }, end);
  expect(event.locals.session?.accountId).toBe("legacy-test-member");
  expect(response.headers.getSetCookie()).toEqual(cookies);
  expect(await old.first()).toEqual(end === pastWindow ? null : before);
});

test("新版の Cookie が無効なら同じ要求で付け替える", async () => {
  const old = await legacySession();
  const before = await old.first();
  const event = requestEvent("/", {
    headers: { Cookie: `__Host-session=invalid; ${legacyCookie}; __Host-session=also-invalid` },
  });
  const response = await runLegacyHandle(
    {
      event,
      resolve: async (next) => {
        const token = readCookie(next.request, "session");
        expect(token).toMatch(/^[0-9a-f]{64}$/);
        expect(next.request.headers.get("Cookie")).toBe(`${legacyCookie}; __Host-session=${token}`);
        return new Response(token);
      },
    },
    pastWindow,
  );
  expect(event.locals.session?.accountId).toBe("test-legacy");
  const token = await response.text();
  expect(response.headers.getSetCookie()).toEqual([
    `__Host-session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=15552000; Secure`,
  ]);
  expect(await old.first()).toEqual(before);
});

test("退会したゲストは旧版の Cookie で戻れない", async () => {
  const old = await legacySession();
  await env.DB.prepare("DELETE FROM accounts WHERE id = 'test-legacy'").run();
  const event = requestEvent("/", { headers: { Cookie: legacyCookie } });
  const response = await runLegacyHandle({ event, resolve: async () => new Response("ok") });
  expect(await old.first()).toBeNull();
  expect(event.locals.session).toBeNull();
  expect(response.headers.getSetCookie()).toEqual([]);
});

test("停止したゲストは旧版の Cookie を付け替えても停止中のまま", async () => {
  await legacySession();
  await env.DB.prepare(
    "INSERT INTO account_suspensions VALUES ('test-legacy', 'spam', ?, NULL, 'admin')",
  )
    .bind(Date.now())
    .run();
  const event = requestEvent("/", { headers: { Cookie: legacyCookie } });
  await runLegacyHandle({ event, resolve: async () => new Response("ok") });
  expect(event.locals.session).toMatchObject({
    accountId: "test-legacy",
    suspension: { reason: "spam", endsAt: null },
  });
});

test("ゲスト作成の POST は付け替えたゲストをそのまま返す", async () => {
  await legacySession();
  const accounts = env.DB.prepare("SELECT COUNT(*) AS count FROM accounts");
  const before = await accounts.first("count");
  const event = requestEvent("/api/session/guest", {
    method: "POST",
    headers: { Cookie: legacyCookie, Origin: "https://next.tetraboard.net" },
    body: "guest",
  });
  const response = await runLegacyHandle({
    event,
    resolve: async (next) => {
      expect(await next.request.text()).toBe("guest");
      return postGuest(next as Parameters<typeof postGuest>[0]);
    },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ account: { id: "test-legacy" } });
  expect(response.headers.getSetCookie()).toEqual([expect.stringMatching(/^__Host-session=/)]);
  expect(await accounts.first("count")).toBe(before);
});

test.each(["non-admin", "guest", "no-session"])("%s は管理画面に入れない", async (state) => {
  const cookie =
    state === "non-admin"
      ? await sessionCookie("test-member", true, "a")
      : state === "guest"
        ? await sessionCookie("test-guest", false, "b")
        : "";
  const admins = "test-admin,test-guest";
  for (const path of ["/admin", "/admin/", "/admin/reports"]) {
    const event = requestEvent(path, { headers: { Cookie: cookie } });
    // ないパスと同じ応答になるよう、何も足さずにページの処理（load の error(404)）へ渡す。
    const response = await runHandle(
      { event, resolve: async () => new Response("not found", { status: 404 }) },
      "local",
      admins,
    );
    expect(event.locals.admin).toBeUndefined();
    expect(response.status).toBe(404);
    expect(response.headers.get("Cache-Control")).toBeNull();
    expect(response.headers.get("X-Robots-Tag")).toBeNull();
  }
});

test("管理者でない人の /admin 以下のデータ要求は、ページの処理に渡さずに 404 を返す", async () => {
  const resolve = vi.fn<() => Promise<Response>>();
  const event = requestEvent("/admin/reports/__data.json", {}, true);
  const response = await runHandle({ event, resolve }, "local", "test-admin");
  expect(resolve).not.toHaveBeenCalled();
  expect(response.status).toBe(404);
  // SvelteKit が、ないパスのデータ要求に返す本文と同じにする。
  expect(await response.json()).toEqual({ status: 404, message: "Not Found" });
});

test("管理者でない人の /admin 以下への POST は、form actions を動かさずに GET として渡す", async () => {
  const requests: Request[] = [];
  const event = requestEvent("/admin/reports?/resolve", {
    method: "POST",
    body: new URLSearchParams({ target: "room_name:0000000001" }),
  });
  const response = await runHandle(
    {
      event,
      resolve: async (next) => {
        requests.push(next.request);
        return new Response("not found", { status: 404 });
      },
    },
    "local",
    "test-admin",
  );
  expect(response.status).toBe(404);
  expect(requests.map((request) => [request.method, request.body])).toEqual([["GET", null]]);
});

test("管理者の応答は保存と検索登録をさせない", async () => {
  const cookie = await sessionCookie("test-admin", true, "c");
  for (const path of [
    "/admin/reports",
    "/admin/users/account",
    "/admin/users/account/__data.json",
  ]) {
    const event = requestEvent(
      path,
      { headers: { Cookie: cookie } },
      path.endsWith("/__data.json"),
    );
    const response = await runHandle(
      { event, resolve: async () => new Response("ok") },
      "local",
      "test-admin",
    );
    expect(event.locals.admin).toBe("test-admin");
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  }
});

test("/administrator は管理画面として扱わない", async () => {
  const response = await runHandle(
    {
      event: requestEvent("/administrator"),
      resolve: async () => new Response("ok"),
    },
    "local",
  );
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBeNull();
  expect(response.headers.get("X-Robots-Tag")).toBeNull();
});

test.each([
  ["POST", "/api/board/topics"],
  ["POST", "/api/board/topics/1/posts"],
  ["DELETE", "/api/board/posts/1"],
])("hooks が掲示板の %s %s の Origin を確かめる", async (method, path) => {
  const resolve = vi.fn<() => Promise<Response>>(async () => new Response(null, { status: 204 }));
  for (const origin of [undefined, "https://other.example", "https://next.tetraboard.net"]) {
    const event = requestEvent(path, {
      method,
      headers: origin ? { Origin: origin } : undefined,
    });
    const response = await runHandle({ event, resolve }, "local");
    expect(response.status).toBe(origin === event.url.origin ? 204 : 403);
    expect(response.headers.get("Cache-Control")).toBeNull();
  }
  expect(resolve).toHaveBeenCalledTimes(1);
});

test("staging では Origin の確認で拒んだ応答も検索から除外する", async () => {
  const resolve = vi.fn<() => Promise<Response>>();
  const response = await runHandle({
    event: requestEvent("/api/session/guest", { method: "POST" }),
    resolve,
  });
  expect(resolve).not.toHaveBeenCalled();
  expect(response.status).toBe(403);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
});

test("staging では Cookie を付け直した応答も検索から除外する", async () => {
  const cookie = "__Host-session=new; Path=/; Secure";
  const mergeCookie = "__Host-guest-merge=guest; Path=/; Secure";
  const response = await runHandle({
    event: requestEvent("/", { headers: { Cookie: "__Host-session=invalid" } }),
    resolve: async () => {
      const headers = new Headers();
      headers.append("Set-Cookie", cookie);
      headers.append("Set-Cookie", mergeCookie);
      return new Response("ok", { headers });
    },
  });
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  expect(response.headers.getSetCookie()).toEqual([
    "__Host-session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0; Secure",
    cookie,
    mergeCookie,
  ]);
  expect(await response.text()).toBe("ok");
});

test.each([
  ["GET", "/account/settings/"],
  ["HEAD", "/account/settings/"],
])("staging の %s %s の転送に検索除外ヘッダーを付ける", async (method, path) => {
  const resolve = vi.fn<() => Promise<Response>>();
  const event = requestEvent(path + "?from=old", {
    method,
    headers: { Cookie: "__Host-session=invalid" },
  });
  const response = await runHandle({ event, resolve });
  expect(resolve).not.toHaveBeenCalled();
  expect(event.locals.session).toBeUndefined();
  expect(response.status).toBe(301);
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  expect(response.headers.get("Location")).toBe("/settings?from=old");
});

test.each([
  ["production", "noindex"],
  ["staging", "noindex, nofollow"],
])(
  "旧版で終わった機能の 410 の画面に検索除外ヘッダーを付ける（%s）",
  async (deployEnv, robotsTag) => {
    for (const path of ["/daily/123", "/daily/123/", "/posts/1"]) {
      const response = await runHandle(
        {
          event: requestEvent(path),
          resolve: async () => new Response("gone", { status: 410 }),
        },
        deployEnv,
      );
      expect(response.status).toBe(410);
      expect(response.headers.get("X-Robots-Tag")).toBe(robotsTag);
    }
  },
);

test("旧 URL への POST は転送しない", async () => {
  const response = await runHandle(
    {
      event: requestEvent("/account/settings", {
        method: "POST",
        headers: { Origin: "https://next.tetraboard.net" },
      }),
      resolve: async () => new Response(null, { status: 404 }),
    },
    "production",
  );
  expect(response.status).toBe(404);
});

test.each([
  "/account",
  "/login",
  "/login/merge",
  "/settings",
  "/settings/sound",
  "/settings/appearance",
  "/settings/notifications",
  "/settings/account",
  "/settings/account-deletion",
])("%s の応答に noindex を付ける", async (path) => {
  const response = await runHandle(
    {
      event: requestEvent(path),
      resolve: async () => new Response(),
    },
    "production",
  );
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex");
});

test.each(["production", "staging"])("robots.txt の sitemap の案内（%s）", async (deployEnv) => {
  const event = requestEvent("/robots.txt");
  const response = await runHandle(
    { event, resolve: async (request) => robots(request) },
    deployEnv,
  );
  expect(await response.text()).toBe(
    "User-agent: *\nDisallow: /dev/ogp/\n" +
      (deployEnv === "staging"
        ? ""
        : "\nSitemap: https://next.tetraboard.net/sitemap.xml\nSitemap: https://next.tetraboard.net/sitemap-board.xml\n"),
  );
  expect(response.headers.get("X-Robots-Tag")).toBe(
    deployEnv === "staging" ? "noindex, nofollow" : null,
  );
});

test("管理者でない人の知らせの試験への POST は GET として渡され、404 になる", async () => {
  const event = requestEvent("/admin/test-error", { method: "POST" });
  const response = await runHandle({
    event,
    resolve: async (next) => {
      expect(next.request.method).toBe("GET");
      try {
        await loadTestError(next as Parameters<typeof loadTestError>[0]);
      } catch (error) {
        if (isHttpError(error, 404)) return new Response("not found", { status: error.status });
        throw error;
      }
      return new Response("ok");
    },
  });
  expect(response.status).toBe(404);
});

test("予期しない JSON エラーにはルート ID と状態コードを記録し、要求の詳細を記録しない", async () => {
  const connecting = [192, 0, 2, 10].join(".");
  const real = [192, 0, 2, 11].join(".");
  const cookie = "fixture_" + "a".repeat(64);
  const token = "query_sample_" + "b".repeat(32);
  const query = "名前";
  const email = "fixture@example.invalid";
  const text = "チャットの文章";
  const event: RequestEvent = {
    ...requestEvent(`/api/rooms/fixture/join?token=${token}&q=${query}`, {
      method: "POST",
      headers: {
        "cf-connecting-ip": connecting,
        "x-real-ip": real,
        cookie: `__Host-session=${cookie}`,
        "x-fixture-email": email,
      },
    }),
    route: { id: "/api/rooms/[roomId]/join" },
  };

  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const error = new SyntaxError(`JSON parse failed: ${text} ${email}`);
    await expect(
      Promise.resolve(handleError({ kind: "unknown", event, error })),
    ).resolves.toBeUndefined();
    expect(log.mock.calls).toEqual([
      [
        {
          event: "unexpected_error",
          route: "/api/rooms/[roomId]/join",
          method: "POST",
          status: 500,
          error: { name: "SyntaxError", stack: expect.any(String) },
        },
      ],
    ]);
    const output = JSON.stringify(log.mock.calls);
    for (const value of [connecting, real, cookie, token, query, event.url.search, email, text]) {
      expect(output).not.toContain(value);
    }
  } finally {
    log.mockRestore();
  }
});

test.each([
  ["staging", "GET", "noindex, nofollow"],
  ["production", "POST", null],
])("%s の http の %s は https へ送る", async (deployEnv, method, robotsTag) => {
  const event = requestEvent("http://example.com/api/session/guest?a=1&b=%2F", { method });
  const resolve = vi.fn<() => Promise<Response>>();
  const response = await runHandle({ event, resolve }, deployEnv);
  expect(resolve).not.toHaveBeenCalled();
  expect(response.status).toBe(308);
  expect(response.headers.get("Location")).toBe("https://example.com/api/session/guest?a=1&b=%2F");
  expect(response.headers.get("X-Robots-Tag")).toBe(robotsTag);
  expect(response.headers.has("Strict-Transport-Security")).toBe(false);
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
});

test("開発の http は転送せず HSTS も付けない", async () => {
  const response = await runHandle(
    {
      event: requestEvent("http://localhost:5173/"),
      resolve: async () => new Response("ok"),
    },
    null,
  );
  expect(response.status).toBe(200);
  expect(response.headers.has("Strict-Transport-Security")).toBe(false);
});

test("http の旧 URL は先に https へ送り、次に新しいパスへ送る", async () => {
  const resolve = vi.fn<() => Promise<Response>>();
  const event = requestEvent("http://example.com/account/settings/?from=old");
  const first = await runHandle({ event, resolve }, "production");
  expect(first.status).toBe(308);
  expect(first.headers.get("Location")).toBe("https://example.com/account/settings/?from=old");
  const second = await runHandle(
    { event: requestEvent(first.headers.get("Location")!), resolve },
    "production",
  );
  expect(second.status).toBe(301);
  expect(second.headers.get("Location")).toBe("/settings?from=old");
  expect(resolve).not.toHaveBeenCalled();
});

test.each([
  {
    path: "/api/session/guest",
    init: { method: "POST" },
    reply: () => json({}),
    status: 403,
  },
  { path: "/account/settings", reply: () => new Response(), status: 301 },
  { path: "/api/players", reply: () => json({}), status: 200 },
  {
    path: "/",
    reply: () =>
      new Response("<p>ok</p>", {
        headers: { "Content-Type": "text/html", "Referrer-Policy": "no-referrer" },
      }),
    status: 200,
  },
])("$path の応答（$status）に共通のヘッダーを付ける", async ({ path, init, reply, status }) => {
  const response = await runHandle(
    { event: requestEvent(path, init), resolve: async () => reply() },
    "production",
  );
  expect(response.status).toBe(status);
  for (const [name, value] of Object.entries(securityHeaders)) {
    expect(response.headers.get(name)).toBe(
      path === "/" && name === "Referrer-Policy" ? "no-referrer" : value,
    );
  }
  expect(response.headers.get("Strict-Transport-Security")).toBe(strictTransportSecurity);
});

test("利用状況の受け口は、期間後も旧版の Cookie を変えず D1 に触れない（ADR 0113）", async () => {
  const prepare = vi.fn<() => never>(() => {
    throw new Error("D1 に触れた");
  });
  const db = new Proxy(env.DB, {
    get: (target, name) =>
      name === "prepare" || name === "batch" ? prepare : Reflect.get(target, name),
  });
  const send = (origin: string) => {
    const event = {
      ...requestEvent("/api/usage", {
        method: "POST",
        headers: { Cookie: legacyCookie, Origin: origin, "Content-Type": "application/json" },
        body: "{}",
      }),
      route: { id: "/api/usage" },
    } as RequestEvent;
    const response = withEnv(
      { ...env, DB: db, DEPLOY_ENV: "staging", ROLLBACK_WINDOW_ENDS_AT: pastWindow },
      () => handle({ event, resolve: async () => new Response(null, { status: 204 }) }),
    ) as Promise<Response>;
    return { event, response };
  };

  const same = send("https://next.tetraboard.net");
  const response = await same.response;
  expect(response.status).toBe(204);
  expect(same.event.locals.session).toBeNull();
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  expect(prepare).not.toHaveBeenCalled();

  // ほかのサイトからの要求は、今までどおり断る。
  expect((await send("https://example.com").response).status).toBe(403);
  expect(prepare).not.toHaveBeenCalled();
});

test("ページの HTML は no-transform を付けて返す（ADR 0110）", async () => {
  const response = await runHandle({
    event: requestEvent("/", { headers: { "Accept-Encoding": "gzip" } }),
    resolve: async () =>
      new Response("<!doctype html><html><body></body></html>", {
        headers: { "Content-Type": "text/html", "Cache-Control": "no-store" },
      }),
  });
  expect(response.headers.get("Cache-Control")).toBe("no-store, no-transform");
  expect(response.headers.get("Content-Encoding")).toBe("gzip");
});

test("Stripe の Webhook は Origin とセッションを確かめずに POST を渡す", async () => {
  const path = "/api/stripe/webhook";
  const event = {
    ...requestEvent(path, {
      method: "POST",
      headers: { Cookie: "__Host-session=invalid", "Content-Type": "application/json" },
      body: "{}",
    }),
    route: { id: path },
  } as RequestEvent;
  const prepare = vi.fn<() => never>(() => {
    throw new Error("D1 に触れた");
  });
  const db = new Proxy(env.DB, {
    get: (target, name) =>
      name === "prepare" || name === "batch" ? prepare : Reflect.get(target, name),
  });
  const response = await (withEnv({ ...env, DB: db }, () =>
    handle({ event, resolve: async () => new Response(null, { status: 204 }) }),
  ) as Promise<Response>);
  expect(response.status).toBe(204);
  expect(event.locals.session).toBeNull();
  expect(response.headers.get("Set-Cookie")).toBeNull();
  expect(prepare).not.toHaveBeenCalled();
});

test.each([
  ["HEAD", 200],
  ["GET", 304],
  ["GET", 204],
])("本文のない HTML の応答（%s %i）には圧縮を頼まない（ADR 0110）", async (method, status) => {
  const response = await runHandle({
    event: requestEvent("/", { method, headers: { "Accept-Encoding": "gzip" } }),
    resolve: async () =>
      new Response(status === 200 ? "<!doctype html>" : null, {
        status,
        headers: { "Content-Type": "text/html" },
      }),
  });
  expect(response.headers.get("Cache-Control")).toBe("no-transform");
  expect(response.headers.get("Content-Encoding")).toBeNull();
});

test("手元の環境では圧縮を頼まない（ADR 0110）", async () => {
  const response = await runHandle(
    {
      event: requestEvent("/", { headers: { "Accept-Encoding": "gzip" } }),
      resolve: async () =>
        new Response("<!doctype html>", { headers: { "Content-Type": "text/html" } }),
    },
    "local",
  );
  expect(response.headers.get("Cache-Control")).toBe("no-transform");
  expect(response.headers.get("Content-Encoding")).toBeNull();
});

test.each([
  ["POST", "shown-account-test", true, 200],
  ["POST", "other", true, 409],
  ["DELETE", "none", false, 200],
  ["POST", undefined, true, 200],
  ["GET", "other", true, 200],
  ["HEAD", "other", true, 200],
] as const)("表示している本人を確かめる（%s、%s、%s）", async (method, shown, signedIn, status) => {
  const headers = new Headers({ Origin: "https://next.tetraboard.net" });
  if (shown !== undefined) headers.set("X-TetraBoard-Account", shown);
  if (signedIn) {
    headers.set("Cookie", await sessionCookie("shown-account-test", false, "d"));
    onTestFinished(async () => {
      await env.DB.prepare("DELETE FROM accounts WHERE id = 'shown-account-test'").run();
    });
  }
  const resolve = vi.fn<() => Promise<Response>>(async () => new Response());
  const response = await runHandle({
    event: requestEvent("/api/feedback", { method, headers }),
    resolve,
  });
  expect(response.status).toBe(status);
  expect(resolve).toHaveBeenCalledTimes(status === 409 ? 0 : 1);
  expect(await response.text()).toBe(
    status === 409 ? JSON.stringify({ error: { code: "account_changed" } }) : "",
  );
  expect(response.headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  expect(response.headers.get("Strict-Transport-Security")).toBe(strictTransportSecurity);
});

test("セッションを読まない要求では表示している本人を照らさない", async () => {
  const event: RequestEvent = {
    ...requestEvent("/api/usage", {
      method: "POST",
      headers: { Origin: "https://next.tetraboard.net", "X-TetraBoard-Account": "shown" },
    }),
    route: { id: "/api/usage" },
  };
  const resolve = vi.fn<() => Promise<Response>>(async () => new Response());
  expect((await runHandle({ event, resolve })).status).toBe(200);
  expect(resolve).toHaveBeenCalledOnce();
});

test("表示と違う本人の要求を止めたときも、付け替えた Cookie は返す", async () => {
  await legacySession();
  const event = requestEvent("/api/feedback", {
    method: "POST",
    headers: {
      Origin: "https://next.tetraboard.net",
      Cookie: legacyCookie,
      "X-TetraBoard-Account": "none",
    },
  });
  const resolve = vi.fn<() => Promise<Response>>(async () => new Response());
  const response = await runLegacyHandle({ event, resolve });
  expect(response.status).toBe(409);
  expect(resolve).not.toHaveBeenCalled();
  expect(response.headers.getSetCookie()).toEqual([
    expect.stringMatching(/^__Host-session=[0-9a-f]{64};/),
  ]);
});
