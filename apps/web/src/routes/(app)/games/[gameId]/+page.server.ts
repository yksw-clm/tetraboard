import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import { readOpenRooms } from "#lib/server/lobby/open-rooms.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id)) error(404);
  depends(openRoomsDependency);
  const rooms = await readOpenRooms(env.DB, locals.session?.accountId ?? null, game.id);
  return { game, rooms };
};
