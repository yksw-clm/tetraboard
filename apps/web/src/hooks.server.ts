import type { Handle } from "@sveltejs/kit/hooks";
import { env } from "cloudflare:workers";
import { resolveSession } from "#lib/server/account/session.ts";
import { adminAccountIds, isAdmin } from "#lib/server/admin/auth.ts";
import { allowsOrigin } from "#lib/server/origin.ts";

export const handle: Handle = async ({ event, resolve }) => {
  // ルートのグループに移しても判定が外れないよう、ルートの ID ではなく URL のパスで見る。
  const { pathname } = event.url;
  const adminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  if (!allowsOrigin(event.request, event.url)) {
    const response = new Response(null, { status: 403 });
    if (env.DEPLOY_ENV === "staging") response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  const { session, setCookie } = await resolveSession(env.DB, event.request, Date.now());
  event.locals.session = session;
  // 管理者でない人には何も足さず、/admin 以下の load と form actions が error(404) を返す。
  // ないパスと同じエラーページと見出しになり、管理画面があることを応答から見分けにくくする。
  const admin =
    adminPath && (await isAdmin(env.DB, adminAccountIds(env.ADMIN_ACCOUNT_IDS), session));
  if (admin && session) event.locals.admin = session.accountId;
  const noIndex = admin || env.DEPLOY_ENV === "staging";
  const response = await resolve(event);
  if (!noIndex && setCookie === undefined) return response;

  const headers = new Headers(response.headers);
  if (admin) headers.set("Cache-Control", "no-store");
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
