import { env, waitUntil } from "cloudflare:workers";
import { callback } from "#lib/server/auth/http.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = ({ request, params, locals }) =>
  callback(
    env.DB,
    request,
    locals.session,
    params.provider,
    loginProviders(env).find(({ id }) => id === params.provider),
    env.LOGIN_RATE_LIMITER,
    undefined,
    env.USAGE_EVENTS,
    { rooms: env.GAME_ROOM, queues: env.MATCH_QUEUE, tournaments: env.TOURNAMENT_QUEUE, waitUntil },
  );
