import { env } from "cloudflare:workers";
import { error } from "@sveltejs/kit";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { gameMatchKind } from "#lib/records/match-kind.ts";
import { readGameMatches } from "#lib/server/records/game-matches.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, locals, url }) => {
  const game = lobbyGame(params.gameId);
  if (!game) error(404);
  const kind = gameMatchKind(url.searchParams.get("kind"));
  const recent = await readGameMatches(env.DB, game.id, locals.session?.accountId ?? null, {
    ...(kind && { kind }),
  });
  return { game, kind, recent, now: Date.now() };
};
