import { gameMatchesStatements, readGameMatchRows } from "#lib/server/records/game-matches.ts";
import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import { gameIntro, weeklyTournamentLabel } from "#lib/server/games/intro.ts";
import { entryTournamentsStatement, readEntryTournaments } from "#lib/server/tournaments/entry.ts";
import { championsStatement, readChampions } from "#lib/server/tournaments/champions.ts";
import {
  openRoomPlayersStatement,
  openRoomsStatement,
  readOpenRoomRows,
} from "#lib/server/lobby/open-rooms.ts";
import { countRankingTopStatement, readCountTop } from "#lib/server/rating/count-ranking.ts";
import { rankingMonth } from "#lib/rating/count-ranking.ts";
import { ownRatingsStatement, readOwnRatings } from "#lib/server/rating/reads.ts";
import { ratingSystem } from "#lib/rating/open-games.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id)) error(404);
  depends(openRoomsDependency);
  const accountId = locals.session?.accountId ?? null;
  const db = env.DB;
  const ratedOpen = ratingSystem(game.id) !== null;
  const now = Date.now();
  const tournamentsOpen = env.WEEKLY_TOURNAMENTS === "open";
  // 大会の札は毎週の大会があるゲームだけに出す。閉じている間は行を読まない（ADR 0209）。
  const weekly = tournamentsOpen ? weeklyTournamentLabel(game.id) : null;
  const ownRated = accountId !== null && ratedOpen;
  const [roomRows, playerRows, rankRows, matchRows, matchProfiles, ...rest] = await db.batch([
    openRoomsStatement(db, accountId, game.id),
    openRoomPlayersStatement(db, accountId, game.id),
    countRankingTopStatement(db, game.id, rankingMonth(now), "wins", 1, now),
    ...gameMatchesStatements(db, game.id, accountId, { limit: 3 }),
    ...(ownRated ? [ownRatingsStatement(db, accountId, { membersOnly: true })] : []),
    ...(weekly
      ? [entryTournamentsStatement(db, now, game.id), championsStatement(db, game.id, now)]
      : []),
  ]);
  const ownRows = ownRated ? rest.shift() : undefined;
  const tournamentRows = weekly ? rest.shift() : undefined;
  const champions = weekly ? readChampions(rest.shift()?.results ?? [], now) : [];
  const [leader] = readCountTop(rankRows!, now);
  return {
    game,
    intro: gameIntro(game.id, { tournaments: tournamentsOpen }),
    ...(weekly
      ? {
          tournament: {
            weekly,
            events: readEntryTournaments(tournamentRows?.results ?? []),
            ...(champions.length ? { champions: champions.map(({ player }) => player.name) } : {}),
          },
        }
      : {}),
    recent: readGameMatchRows(game.id, matchRows!.results, matchProfiles!.results, now),
    now,
    rooms: readOpenRoomRows(roomRows!.results, playerRows!.results),
    ratedOpen,
    ownRating: readOwnRatings(ownRows?.results ?? []).find((row) => row.gameId === game.id) ?? null,
    leader: leader ? { name: leader.player.name, wins: leader.value } : null,
  };
};
