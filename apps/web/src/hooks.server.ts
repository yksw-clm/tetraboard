import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import { resolveSession } from "#lib/server/account/session.ts";
import { allowsOrigin } from "#lib/server/origin.ts";

export const handle: Handle = async ({ event, resolve }) => {
  const noIndex = env.DEPLOY_ENV === "staging";
  if (!allowsOrigin(event.request, event.url)) {
    const response = new Response(null, { status: 403 });
    if (noIndex) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  const { session, setCookie } = await resolveSession(env.DB, event.request, Date.now());
  event.locals.session = session;
  const response = await resolve(event);
  if (!noIndex && setCookie === undefined) return response;

  const headers = new Headers(response.headers);
  if (noIndex) headers.set("X-Robots-Tag", "noindex, nofollow");
  if (setCookie !== undefined) {
    // 作成時はルートが同じ名前の Cookie を発行するので、削除を先に適用する。
    const routeCookies = headers.getSetCookie();
    headers.delete("Set-Cookie");
    headers.append("Set-Cookie", setCookie);
    for (const cookie of routeCookies) headers.append("Set-Cookie", cookie);
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
