import { env } from "cloudflare:workers";
import { clientAddress } from "@tetraboard/client-address";
import { error, json } from "@sveltejs/kit";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { gameMatchKind } from "#lib/records/match-kind.ts";
import { parseMatchCursor } from "#lib/server/account/mypage.ts";
import { readGameMatches } from "#lib/server/records/game-matches.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

export const GET: RequestHandler = async ({ params, request, url, locals, setHeaders }) => {
  const { success } = await env.PLAYERS_RATE_LIMITER.limit({
    key: `game-matches:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success)
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });
  setHeaders(headers);
  const game = lobbyGame(params.gameId);
  if (!game) error(404);
  const value = url.searchParams.get("before");
  const kind = gameMatchKind(url.searchParams.get("kind"));
  const before = value === null ? undefined : parseMatchCursor(value);
  if (before === null || (url.searchParams.has("kind") && !kind)) error(400);
  return json(
    await readGameMatches(env.DB, game.id, locals.session?.accountId ?? null, {
      ...(before && { before }),
      ...(kind && { kind }),
    }),
  );
};
