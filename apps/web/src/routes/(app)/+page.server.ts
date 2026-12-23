import { env } from "cloudflare:workers";
import { gameEntry, gameIds } from "#lib/games/index.ts";
import { lobbyTopics } from "#lib/server/board/read.ts";
import { lobbyAnnouncement } from "#lib/server/announcements/reads.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import { favoritesStatement, readFavorites } from "#lib/server/lobby/favorites.ts";
import { readOpenRooms } from "#lib/server/lobby/open-rooms.ts";
import { readPreviousMatch } from "#lib/server/lobby/previous-match.ts";
import { parseSavedSettings } from "#lib/server/lobby/rules.ts";
import { ratedGames } from "#lib/rating/open-games.ts";
import { ownRatingsStatement, readOwnRatings } from "#lib/server/rating/reads.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, depends }) => {
  depends(openRoomsDependency);
  const accountId = locals.session?.accountId ?? null;
  const now = Date.now();
  const [rooms, previous, [favorites, ratings], announcement, boardTopics] = await Promise.all([
    readOpenRooms(env.DB, accountId, gameIds()),
    accountId === null
      ? null
      : readPreviousMatch(env.DB, accountId, (gameId, input) =>
          gameEntry(gameId) ? parseSavedSettings(gameId, input) : null,
        ),
    accountId === null
      ? []
      : env.DB.batch([
          favoritesStatement(env.DB, accountId),
          // レート戦を開いたゲームがなければ、本人のレートは読まない（ADR 0122 の決定 4）。
          ...(ratedGames().length > 0
            ? [ownRatingsStatement(env.DB, accountId, { membersOnly: true })]
            : []),
        ]),
    lobbyAnnouncement(env.DB, now).catch((cause: unknown) => {
      console.error("ロビーのお知らせを読み込めませんでした", cause);
      return null;
    }),
    // 掲示板が読めなくても、ロビーは開く。
    lobbyTopics(env.DB, now, accountId).catch((cause: unknown) => {
      console.error("ロビーの掲示板を読み込めませんでした", cause);
      return null;
    }),
  ]);
  return {
    announcement: announcement && {
      id: announcement.id,
      title: announcement.title,
      kind: announcement.kind,
      date: announcement.date,
    },
    rooms,
    previous,
    now,
    boardTopics,
    favorites: readFavorites(favorites?.results ?? []),
    ratings: readOwnRatings(ratings?.results ?? []),
  };
};
