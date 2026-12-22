import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import {
  openRoomsStatement,
  readOpenRoomRows,
  readOpenRooms,
} from "#lib/server/lobby/open-rooms.ts";
import { rankingTopStatement, readRankingResults } from "#lib/server/rating/ranking.ts";
import { ratingSystem } from "#lib/server/rating/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id)) error(404);
  depends(openRoomsDependency);
  const accountId = locals.session?.accountId ?? null;
  const db = env.DB;
  if (ratingSystem(game.id) === null) {
    return {
      game,
      rooms: await readOpenRooms(db, accountId, game.id),
      rankingOpen: false,
      leader: null,
    };
  }
  const [roomRows, ...rankRows] = await db.batch([
    openRoomsStatement(db, accountId, game.id),
    rankingTopStatement(db, game.id, 1),
  ]);
  const [leader] = readRankingResults(game.id, rankRows).top;
  return {
    game,
    rooms: await readOpenRoomRows(db, roomRows!.results),
    rankingOpen: true,
    leader: leader ? { name: leader.player.name, rating: leader.rating } : null,
  };
};
