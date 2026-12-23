import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import {
  openRoomPlayersStatement,
  openRoomsStatement,
  readOpenRoomRows,
  readOpenRooms,
} from "#lib/server/lobby/open-rooms.ts";
import { rankingTopStatement, readRankingResults } from "#lib/server/rating/ranking.ts";
import { ownRatingsStatement, readOwnRatings } from "#lib/server/rating/reads.ts";
import { ratingSystem } from "#lib/rating/open-games.ts";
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
      ownRating: null,
    };
  }
  const [roomRows, playerRows, rankRows, ownRows] = await db.batch([
    openRoomsStatement(db, accountId, game.id),
    openRoomPlayersStatement(db, accountId, game.id),
    rankingTopStatement(db, game.id, 1),
    ...(accountId ? [ownRatingsStatement(db, accountId, { membersOnly: true })] : []),
  ]);
  const [leader] = readRankingResults(game.id, [rankRows!]).top;
  return {
    game,
    rooms: readOpenRoomRows(roomRows!.results, playerRows!.results),
    rankingOpen: true,
    ownRating: readOwnRatings(ownRows?.results ?? []).find((row) => row.gameId === game.id) ?? null,
    leader: leader ? { name: leader.player.name, rating: leader.rating } : null,
  };
};
