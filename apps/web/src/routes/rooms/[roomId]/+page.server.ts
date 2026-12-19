import { env } from "cloudflare:workers";
import { roomShape } from "#lib/server/room/http.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, request }) => ({
  shape: await roomShape(request, params.roomId, {
    rooms: env.GAME_ROOM,
    accessLimiter: env.ROOM_ACCESS_RATE_LIMITER,
  }),
});
