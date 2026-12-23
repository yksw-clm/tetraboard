import { env, waitUntil } from "cloudflare:workers";
import { logout } from "#lib/server/auth/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request, locals }) =>
  logout(env.DB, request, locals.session, {
    rooms: env.GAME_ROOM,
    queues: env.MATCH_QUEUE,
    tournaments: env.TOURNAMENT_QUEUE,
    waitUntil,
  });
