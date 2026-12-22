import { env } from "cloudflare:workers";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { getAccount } from "#lib/server/account/account.ts";
import { addFavorite, removeFavorite } from "#lib/server/lobby/favorites.ts";
import { allowsOrigin } from "#lib/server/origin.ts";
import type { RequestHandler } from "./$types";

const headers = { "Cache-Control": "no-store" };

function failure(code: string, status: number) {
  return Response.json(
    { error: { code } },
    { status, headers: status === 429 ? { ...headers, "Retry-After": "60" } : headers },
  );
}

function writeFavorite(write: typeof addFavorite): RequestHandler {
  return async ({ locals, request, url, params }) => {
    if (!allowsOrigin(request, url)) return failure("forbidden", 403);
    const account = await getAccount(env.DB, locals.session);
    if (account.state === "none") return failure("unauthorized", 401);
    const game = lobbyGame(params.gameId);
    if (!game) return failure("unknown_game", 404);
    const { success } = await env.FAVORITE_RATE_LIMITER.limit({ key: `favorite:${account.id}` });
    if (!success) return failure("favorite_limit", 429);
    await write(env.DB, account.id, game.id);
    return new Response(null, { status: 204, headers });
  };
}

export const PUT = writeFavorite(addFavorite);
export const DELETE = writeFavorite(removeFavorite);
