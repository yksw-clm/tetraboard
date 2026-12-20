import { env } from "cloudflare:workers";
import { gameEntry, gameIds } from "#lib/games/index.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import { readOpenRooms } from "#lib/server/lobby/open-rooms.ts";
import { readPreviousMatch } from "#lib/server/lobby/previous-match.ts";
import { parseSavedSettings } from "#lib/server/lobby/rules.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals, depends }) => {
  depends(openRoomsDependency);
  const accountId = locals.session?.accountId ?? null;
  const [rooms, previous] = await Promise.all([
    readOpenRooms(env.DB, accountId, gameIds()),
    accountId === null
      ? null
      : readPreviousMatch(env.DB, accountId, (gameId, input) =>
          gameEntry(gameId) ? parseSavedSettings(gameId, input) : null,
        ),
  ]);
  return { rooms, previous };
};
