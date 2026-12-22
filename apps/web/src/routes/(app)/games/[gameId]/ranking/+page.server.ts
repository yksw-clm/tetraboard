import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { ratedGames, ratingSystem } from "#lib/rating/open-games.ts";
import { readRanking } from "#lib/server/rating/ranking.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !ratingSystem(game.id)) error(404);
  setHeaders({ "X-Robots-Tag": "noindex" });

  return {
    game,
    openGames: ratedGames(),
    ...(await readRanking(env.DB, game.id, locals.session?.accountId ?? null)),
  };
};
