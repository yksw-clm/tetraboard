import { json, type RequestEvent } from "@sveltejs/kit";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { logError } from "@tetraboard/error-log";
import { env } from "cloudflare:workers";
import { isLegacyGone, legacyRedirect } from "#lib/seo/legacy-urls.ts";
import { resolveSession } from "#lib/server/account/session.ts";
import { adminAccountIds, isAdmin } from "#lib/server/admin/auth.ts";
import { allowsOrigin } from "#lib/server/origin.ts";

export const handleError: HandleServerError = ({ kind, event, error }) => {
  if (kind !== "unknown") return;
  logError(
    "unexpected_error",
    { route: event.route.id, method: event.request.method, status: 500 },
    error,
  );
};

const privatePagePaths = new Set([
  "/account",
  "/login",
  "/login/merge",
  "/settings",
  "/settings/account-deletion",
]);

// 管理者でない人への /admin 以下の応答を、ないパスと同じにする。各ページの確かめと合わせて守りを二重にする。
// - データ要求（__data.json）は、load を通さずに、ないパスと同じ JSON の 404 を返す。
// - GET・HEAD 以外は、本文を捨てて GET として扱い、form actions を動かさない。
// - ページの HTML は、/admin の load が error(404, "Not Found") を返し、ないパスと同じエラーページになる。
async function resolveHidden(event: RequestEvent, resolve: Parameters<Handle>[0]["resolve"]) {
  if (event.isDataRequest) return json({ status: 404, message: "Not Found" }, { status: 404 });
  const { method } = event.request;
  if (method === "GET" || method === "HEAD") return resolve(event);
  const request = new Request(event.url, { headers: event.request.headers });
  return resolve({ ...event, request });
}

export const handle: Handle = async ({ event, resolve }) => {
  // ルートのグループに移しても判定が外れないよう、ルートの ID ではなく URL のパスで見る。
  const { pathname } = event.url;
  const adminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  const staging = env.DEPLOY_ENV === "staging";
  if (!allowsOrigin(event.request, event.url)) {
    const response = new Response(null, { status: 403 });
    if (staging) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  // TB-109 で入れる http から https への 308 は、この旧版の URL の転送より前に置く（ADR 0088 の決定 3）。
  // http の旧 URL は 2 回の転送になるが、旧版も http を https へ送っていたので、検索と共有に残るのは https の URL である。
  const { method } = event.request;
  if (method === "GET" || method === "HEAD") {
    const response = legacyRedirect(event.url);
    if (response) {
      if (staging) response.headers.set("X-Robots-Tag", "noindex, nofollow");
      return response;
    }
  }

  const { session, setCookie } = await resolveSession(env.DB, event.request, Date.now());
  event.locals.session = session;
  const admin =
    adminPath && (await isAdmin(env.DB, adminAccountIds(env.ADMIN_ACCOUNT_IDS), session));
  if (admin && session) event.locals.admin = session.accountId;
  const noIndex =
    admin || staging
      ? "noindex, nofollow"
      : privatePagePaths.has(pathname) || isLegacyGone(pathname)
        ? "noindex"
        : null;
  const response = adminPath && !admin ? await resolveHidden(event, resolve) : await resolve(event);
  if (!noIndex && setCookie === undefined) return response;

  const headers = new Headers(response.headers);
  if (admin) headers.set("Cache-Control", "no-store");
  if (noIndex) headers.set("X-Robots-Tag", noIndex);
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
