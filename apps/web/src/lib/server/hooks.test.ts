import type { RequestEvent } from "@sveltejs/kit";
import { env, withEnv } from "cloudflare:workers";
import { expect, test, vi } from "vitest";
import { handle } from "../../hooks.server";

function runHandle(options: Parameters<typeof handle>[0], deployEnv = "staging") {
  return withEnv({ ...env, DEPLOY_ENV: deployEnv }, () => handle(options)) as Promise<Response>;
}

function requestEvent(path: string, init?: RequestInit): RequestEvent {
  const url = new URL(path, "https://next.tetraboard.net");
  return { url, request: new Request(url, init), locals: {} } as RequestEvent;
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
