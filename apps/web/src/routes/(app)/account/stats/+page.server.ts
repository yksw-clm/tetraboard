import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { parseStatsQuery } from "#lib/mypage/detailed-stats.ts";
import { statsAccess } from "#lib/mypage/stats-access.ts";
import { readDetailedStats } from "#lib/server/account/detailed-stats.ts";
import { isPremium, readPremiumUntil } from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import type { PageServerLoad } from "./$types";

// Cache-Control は (app) のレイアウトが no-store にしている。
export const load = (async ({ locals, url }) => {
  const session = locals.session;
  const until = session ? await readPremiumUntil(env.DB, session.accountId) : null;
  const access = statsAccess(isPremium(until, Date.now()), premiumOffered(env));
  if (access === "entry") return { access };
  if (access === "hidden" || !session) error(404);
  const query = parseStatsQuery(url, lobbyGames);
  const stats = await readDetailedStats(env.DB, session.accountId, query);
  return { access, stats, games: lobbyGames, now: query.now };
}) satisfies PageServerLoad;
