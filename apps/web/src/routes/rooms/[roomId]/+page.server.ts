import { env } from "cloudflare:workers";
import { roomShape } from "#lib/server/room/http.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ params, request }) => ({
  shape: await roomShape(request, params.roomId, {
    rooms: env.GAME_ROOM,
    shapeLimiter: env.ROOM_SHAPE_RATE_LIMITER,
  }),
});
