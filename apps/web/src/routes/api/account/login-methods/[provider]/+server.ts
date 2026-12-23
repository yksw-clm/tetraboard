import { env } from "cloudflare:workers";
import { isProviderId } from "#lib/auth.ts";
import { authRedirect } from "#lib/server/auth/flow.ts";
import { beginLink, linkRedirect, unlinkLoginMethod } from "#lib/server/auth/link.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };
const statuses = {
  unauthorized: 401,
  forbidden: 403,
  login_required: 403,
  account_suspended: 403,
  not_found: 404,
  last_method: 409,
  rate_limited: 429,
};

function failure(code: keyof typeof statuses) {
  return Response.json(
    { error: { code } },
    {
      status: statuses[code],
      headers: code === "rate_limited" ? { ...headers, "Retry-After": "60" } : headers,
    },
  );
}

async function isMember(accountId: string) {
  return (
    (await env.DB.prepare("SELECT 1 FROM account_identities WHERE account_id = ? LIMIT 1")
      .bind(accountId)
      .first()) !== null
  );
}

const limit = (accountId: string) =>
  env.LOGIN_METHOD_RATE_LIMITER.limit({ key: `login-method:${accountId}` });

export const POST: RequestHandler = async ({ request, url, params, locals: { session } }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden");
  if (!session) return authRedirect("/login?returnTo=%2Fsettings%2Faccount", []);
  if (!(await isMember(session.accountId))) return failure("login_required");
  const provider = loginProviders(env).find(({ id }) => id === params.provider);
  if (!provider) return failure("not_found");
  if (!(await limit(session.accountId)).success) return linkRedirect(provider.id, "rate_limited");
  return beginLink(request, provider, session);
};

export const DELETE: RequestHandler = async ({ request, url, params, locals: { session } }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden");
  if (!session) return failure("unauthorized");
  if (!(await isMember(session.accountId))) return failure("login_required");
  if (!(await limit(session.accountId)).success) return failure("rate_limited");
  if (!isProviderId(params.provider)) return failure("not_found");
  const code = await unlinkLoginMethod(env.DB, session, params.provider, Date.now());
  return code ? failure(code) : new Response(null, { status: 204, headers });
};
