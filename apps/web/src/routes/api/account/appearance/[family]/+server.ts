import { env } from "cloudflare:workers";
import { appearanceCatalog, isAppearanceFamily } from "#lib/appearance/catalog.ts";
import { getAccount } from "#lib/server/account/account.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

function failure(code: string, status: number) {
  return Response.json(
    { error: { code } },
    { status, headers: status === 429 ? { ...headers, "Retry-After": "60" } : headers },
  );
}

export const PUT: RequestHandler = async ({ locals, request, url, params }) => {
  if (!allowsOrigin(request, url)) return failure("forbidden", 403);
  const account = await getAccount(env.DB, locals.session);
  if (account.state === "none") return failure("unauthorized", 401);
  const { family } = params;
  if (!isAppearanceFamily(family)) return failure("unknown_family", 404);

  const body: unknown = await request.json().catch(() => null);
  const choice = body && typeof body === "object" && "choice" in body ? body.choice : undefined;
  const entry = appearanceCatalog[family].find(({ id }) => id === choice);
  if (!entry) return failure("unknown_choice", 400);
  const { success } = await env.FAVORITE_RATE_LIMITER.limit({ key: `appearance:${account.id}` });
  if (!success) return failure("appearance_limit", 429);

  const result = await env.DB.prepare(`
    WITH clock(now) AS (SELECT CAST(ROUND(unixepoch('subsec') * 1000) AS INTEGER))
    INSERT INTO appearance_choices (account_id, family, choice, updated_at)
    SELECT ?1, ?2, ?3, now FROM clock
    WHERE ?4 = 0 OR ${premiumUntilSql("?1")} > now
    ON CONFLICT (account_id, family) DO UPDATE SET
      choice = excluded.choice, updated_at = excluded.updated_at
  `)
    .bind(account.id, family, entry.id, entry.tier === "premium" ? 1 : 0)
    .run();
  if (!result.meta.changes) return failure("premium_required", 403);
  return new Response(null, { status: 204, headers });
};
