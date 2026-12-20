import { env } from "cloudflare:workers";
import { getAccount } from "#lib/server/account/account.ts";
import { createRoomResponse } from "#lib/server/room/http.ts";
import { newRoomId } from "#lib/server/room/room-id.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, request }) =>
  createRoomResponse(request, locals.session, {
    rooms: env.GAME_ROOM,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    newRoomId,
    accountState: async (session) => (await getAccount(env.DB, session)).state,
  });
