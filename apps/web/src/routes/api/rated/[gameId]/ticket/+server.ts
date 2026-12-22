import { env } from "cloudflare:workers";
import { ratedTicketResponse } from "#lib/server/rated/ticket.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, params, request }) =>
  ratedTicketResponse(request, params.gameId, locals.session, {
    db: env.DB,
    rooms: env.GAME_ROOM,
    queues: env.MATCH_QUEUE,
    limiter: env.RATED_TICKET_RATE_LIMITER,
  });
