import { env } from "cloudflare:workers";
import { joinRoomResponse } from "#lib/server/room/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, params, request }) =>
  joinRoomResponse(request, params.roomId, locals.session, {
    rooms: env.GAME_ROOM,
    accessLimiter: env.ROOM_ACCESS_RATE_LIMITER,
  });
