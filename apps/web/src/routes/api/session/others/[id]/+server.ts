import { env, waitUntil } from "cloudflare:workers";
import { endOtherSessions } from "#lib/server/account/devices.ts";
import type { RequestHandler } from "./$types";

export const DELETE: RequestHandler = ({ locals, params }) =>
  endOtherSessions(
    env.DB,
    locals.session,
    Date.now(),
    {
      rooms: env.GAME_ROOM,
      queues: env.MATCH_QUEUE,
      tournaments: env.TOURNAMENT_QUEUE,
      waitUntil,
    },
    params.id,
  );
