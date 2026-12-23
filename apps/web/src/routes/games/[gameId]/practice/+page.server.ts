import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { gameEntry } from "#lib/games/index.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { getAccount } from "#lib/server/account/account.ts";
import { readAppearance } from "#lib/server/appearance/read.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, setHeaders }) => {
  const game = lobbyGame(params.gameId);
  if (!game || !gameEntry(game.id) || !game.canAddCpu) error(404);
  setHeaders({ "Cache-Control": "no-store" });
  const [account, appearance] = await Promise.all([
    getAccount(env.DB, locals.session),
    readAppearance(env.DB, locals.session?.accountId ?? null),
  ]);
  // 本人がいなければゲストを作らず、「ゲスト」と出す（ADR 0061）。
  const player =
    account.state === "none"
      ? { name: "ゲスト" }
      : { name: account.profile.name, avatar: account.profile.avatar };
  return { game, player, ...appearance };
};
