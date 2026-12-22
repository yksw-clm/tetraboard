import { env } from "cloudflare:workers";
import { loadMatch } from "#lib/server/replay/match.ts";
import type { PageServerLoad } from "./$types";

export const load = (async ({ params, locals, setHeaders, url }) => {
  setHeaders({ "X-Robots-Tag": "noindex", "Cache-Control": "private, no-store" });
  return loadMatch(env.DB, params.matchId, locals.session?.accountId ?? null, url);
}) satisfies PageServerLoad;
