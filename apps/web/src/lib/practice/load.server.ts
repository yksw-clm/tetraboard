import { env } from "cloudflare:workers";
import { error, type RequestEvent } from "@sveltejs/kit";
import { hasGame } from "#lib/games/ids.ts";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { getAccount } from "#lib/server/account/account.ts";
import { readAppearance } from "#lib/server/appearance/read.ts";

export function practiceLoad(gameId: string) {
  return async ({ locals, setHeaders }: Pick<RequestEvent, "locals" | "setHeaders">) => {
    const game = lobbyGame(gameId);
    if (!game || !hasGame(game.id) || !game.canAddCpu) error(404);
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
}

export type PracticeData = Awaited<ReturnType<ReturnType<typeof practiceLoad>>>;
