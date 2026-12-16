import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import { resolveSession } from "#lib/server/account/session.ts";
import { allowsOrigin } from "#lib/server/origin.ts";

export const handle: Handle = async ({ event, resolve }) => {
  if (!allowsOrigin(event.request, event.url)) return new Response(null, { status: 403 });

  const { session, setCookie } = await resolveSession(env.DB, event.request, Date.now());
  event.locals.session = session;
  const response = await resolve(event);
  if (setCookie === undefined) return response;

  const headers = new Headers(response.headers);
  // 作成時はルートが同じ名前の Cookie を発行するので、削除を先に適用する。
  const routeCookies = headers.getSetCookie();
  headers.delete("Set-Cookie");
  headers.append("Set-Cookie", setCookie);
  for (const cookie of routeCookies) headers.append("Set-Cookie", cookie);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
