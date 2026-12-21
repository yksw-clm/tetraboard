import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { displayName } from "#lib/lobby/room-name.ts";
import { getAccount } from "#lib/server/account/account.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id) || !game.canAddCpu) error(404);
  setHeaders({ "Cache-Control": "no-store" });
  const account = await getAccount(env.DB, locals.session);
  return { game, playerName: displayName(account.state) };
};
