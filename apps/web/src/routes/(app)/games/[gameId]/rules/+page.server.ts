import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { PageServerLoad } from "./$types";

export const load = ({ params }: Pick<Parameters<PageServerLoad>[0], "params">) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id)) error(404);
  return { game };
};
