import { env, waitUntil } from "cloudflare:workers";
import { discardGuest, mergeGuest } from "#lib/server/auth/merge.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ request, locals }) =>
  mergeGuest(env.DB, request, locals.session, Date.now());
export const DELETE: RequestHandler = ({ request }) =>
  discardGuest(env.DB, request, Date.now(), {
    rooms: env.GAME_ROOM,
    queues: env.MATCH_QUEUE,
    tournaments: env.TOURNAMENT_QUEUE,
    waitUntil,
  });
