import { imageKinds } from "#lib/images/kinds.ts";
import { json, type RequestEvent } from "@sveltejs/kit";
import type { Handle, HandleServerError } from "@sveltejs/kit/hooks";
import { logError } from "@tetraboard/error-log";
import { env } from "cloudflare:workers";
import { isLegacyGone, legacyRedirect } from "#lib/seo/legacy-urls.ts";
import { resolveSession } from "#lib/server/account/session.ts";
import { adminAccountIds, isAdmin } from "#lib/server/admin/auth.ts";
import { withoutTransform } from "#lib/server/no-transform.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import { securityHeaders, strictTransportSecurity } from "#lib/server/security-headers.ts";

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
  "/account/stats",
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

async function handleRequest({ event, resolve }: Parameters<Handle>[0]) {
  const deployEnv = env.DEPLOY_ENV;
  const staging = deployEnv === "staging";

  // 旧 URL は先に https へ 308 で送り、次の要求で行き先へ 301 で送る（ADR 0088）。
  if (event.url.protocol === "http:" && (staging || deployEnv === "production")) {
    const target = new URL(event.request.url);
    target.protocol = "https:";
    return new Response(null, {
      status: 308,
      headers: {
        Location: target.href,
        ...(staging ? { "X-Robots-Tag": "noindex, nofollow" } : {}),
      },
    });
  }

  // ルートのグループに移しても判定が外れないよう、ルートの ID ではなく URL のパスで見る。
  const { pathname } = event.url;
  const adminPath = pathname === "/admin" || pathname.startsWith("/admin/");
  // 画像の受付は開いているかを先に確かめるので、Origin はルートで断る。
  const imageUpload =
    event.request.method === "POST" &&
    imageKinds.find(({ prefix }) => event.route?.id === `/api/account/images/${prefix}`);
  const stripeWebhook =
    event.route?.id === "/api/stripe/webhook" && event.request.method === "POST";
  const originAllowed = stripeWebhook || allowsOrigin(event.request, event.url);
  if (!imageUpload && !originAllowed) {
    const response = new Response(null, { status: 403 });
    if (staging) response.headers.set("X-Robots-Tag", "noindex, nofollow");
    return response;
  }

  const { method } = event.request;
  if (method === "GET" || method === "HEAD") {
    const response = legacyRedirect(event.url);
    if (response) {
      if (staging) response.headers.set("X-Robots-Tag", "noindex, nofollow");
      return response;
    }
  }

  // 配信する画像は誰にでも同じ。Cookie を読まず、更新もしない。
  const publicImage = imageKinds.some(
    ({ prefix }) => event.route?.id === `/api/images/${prefix}/[id]`,
  );
  // 利用状況の受け口はセッションを使わない。ページを開くたびに呼ばれるので、D1 に触れない（ADR 0113）。
  const usage = event.route?.id === "/api/usage";
  const skipSession =
    publicImage ||
    usage ||
    stripeWebhook ||
    (imageUpload && (env[imageUpload.binding] !== "open" || !originAllowed));
  const { session, setCookie } = skipSession
    ? { session: null, setCookie: undefined }
    : await resolveSession(env.DB, event.request, Date.now());
  event.locals.session = session;
  const admin =
    adminPath && (await isAdmin(env.DB, adminAccountIds(env.ADMIN_ACCOUNT_IDS), session));
  if (admin && session) event.locals.admin = session.accountId;
  const privatePage = privatePagePaths.has(pathname);
  const noIndex =
    admin || staging
      ? "noindex, nofollow"
      : privatePage || isLegacyGone(pathname)
        ? "noindex"
        : null;
  const response = adminPath && !admin ? await resolveHidden(event, resolve) : await resolve(event);
  if (!noIndex && setCookie === undefined) return response;

  const headers = new Headers(response.headers);
  if (admin || privatePage) headers.set("Cache-Control", "no-store");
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
}

export const handle: Handle = async (options) => {
  const response = await handleRequest(options);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(securityHeaders)) {
    if (!headers.has(name)) headers.set(name, value);
  }
  if (options.event.url.protocol === "https:" && !headers.has("Strict-Transport-Security")) {
    headers.set("Strict-Transport-Security", strictTransportSecurity);
  }
  const deployed = env.DEPLOY_ENV === "staging" || env.DEPLOY_ENV === "production";
  const hasBody =
    response.body !== null &&
    options.event.request.method !== "HEAD" &&
    response.status !== 204 &&
    response.status !== 304;
  withoutTransform(options.event.request, headers, deployed && hasBody);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
};
