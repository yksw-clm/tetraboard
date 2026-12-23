import { env } from "cloudflare:workers";
import { loadOwnProfile } from "#lib/server/profile/players.ts";
import { createRoomResponse } from "#lib/server/room/http.ts";
import { newRoomId } from "#lib/server/room/room-id.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, request }) =>
  createRoomResponse(request, locals.session, {
    rooms: env.GAME_ROOM,
    db: env.DB,
    createLimiter: env.ROOM_CREATE_RATE_LIMITER,
    newRoomId,
    accountName: async (session) => (await loadOwnProfile(env.DB, session.accountId)).name,
  });
