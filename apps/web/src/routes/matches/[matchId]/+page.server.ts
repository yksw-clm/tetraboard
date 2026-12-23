import { env } from "cloudflare:workers";
import { advantageAccess } from "#lib/advantage/access.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { loadMatch } from "#lib/server/replay/match.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ params, locals, setHeaders, url }) => {
  setHeaders({ "X-Robots-Tag": "noindex", "Cache-Control": "private, no-store" });
  const match = await loadMatch(env.DB, params.matchId, locals.session?.accountId ?? null, url);
  return {
    ...match,
    premium: match.viewerPremium,
    canSave: locals.session !== null,
    advantageAccess: advantageAccess(match.gameId, match.viewerPremium, premiumOffered(env)),
  };
}) satisfies PageServerLoad;
