import { env } from "cloudflare:workers";
import { reportResponse } from "#lib/server/report/http.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, request }) =>
  reportResponse(request, locals.session, {
    db: env.DB,
    rooms: env.GAME_ROOM,
    limiter: env.REPORT_RATE_LIMITER,
    now: Date.now,
    newId: () => crypto.randomUUID(),
  });
