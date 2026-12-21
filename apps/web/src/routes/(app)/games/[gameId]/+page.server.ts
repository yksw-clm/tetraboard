import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { practiceLevels } from "#lib/practice/options.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { openRoomsDependency } from "#lib/lobby/open-rooms.ts";
import { readOpenRooms } from "#lib/server/lobby/open-rooms.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, depends }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id)) error(404);
  depends(openRoomsDependency);
  const rooms = await readOpenRooms(env.DB, locals.session?.accountId ?? null, game.id);
  // サーバーでは CPU の規則を読み込まない。強さの値は練習の画面でも規則の `cpu.levels` と照らす（ADR 0061）。
  return {
    game,
    rooms,
    practiceLevels: game.canAddCpu ? practiceLevels.map(({ level }) => level) : [],
  };
};
