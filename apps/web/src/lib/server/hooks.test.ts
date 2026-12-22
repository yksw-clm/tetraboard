import type { RequestEvent } from "@sveltejs/kit";
import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { handle } from "../../hooks.server";
import { hashSessionToken, SESSION_LIFETIME_MS } from "./account/session";

function runHandle(options: Parameters<typeof handle>[0], deployEnv = "staging", admins?: string) {
  return withEnv({ ...env, DEPLOY_ENV: deployEnv, ADMIN_ACCOUNT_IDS: admins }, () =>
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

async function sessionCookie(accountId: string, member: boolean, tokenDigit: string) {
  const now = Date.now();
  const token = tokenDigit.repeat(64);
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, now),
    env.DB.prepare(
      "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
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
