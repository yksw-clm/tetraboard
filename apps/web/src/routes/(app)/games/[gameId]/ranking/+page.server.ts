import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { rankingKinds, rankingMonth } from "#lib/rating/count-ranking.ts";
import { readCountRanking } from "#lib/server/rating/count-ranking.ts";
import { readRanking } from "#lib/server/rating/ranking.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders, url }) => {
  const game = lobbyGame(params.gameId);
  if (!game) error(404);
  setHeaders({ "X-Robots-Tag": "noindex" });

  const selected = url.searchParams.get("type");
  const type = rankingKinds(game).find(({ value }) => value === selected)?.value ?? "wins";
  const period = url.searchParams.get("period") === "all" ? ("all" as const) : ("month" as const);
  const now = Date.now();
  const month = rankingMonth(now);
  const accountId = locals.session?.accountId ?? null;
  const base = { game, period, month, accountId };
  if (type === "rating") {
    const { top, viewer } = await readRanking(env.DB, game.id, accountId, now);
    return {
      ...base,
      type,
      top: top.map((row) => ({ ...row, value: row.rating })),
      viewer:
        viewer && "rating" in viewer ? { ...viewer, value: viewer.rating, next: null } : viewer,
    };
  }
  return {
    ...base,
    type,
    ...(await readCountRanking(
      env.DB,
      game.id,
      period === "all" ? "all" : month,
      type,
      accountId,
      now,
    )),
  };
};
