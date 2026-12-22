import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { isRatedOpen } from "@tetraboard/rating";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";
import { readRanking } from "#lib/server/rating/ranking.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !isRatedOpen(game.id)) error(404);
  setHeaders({ "X-Robots-Tag": "noindex" });

  return {
    game,
    openGames: lobbyGames.filter(({ id }) => isRatedOpen(id)),
    ...(await readRanking(env.DB, game.id, locals.session?.accountId ?? null)),
  };
};
