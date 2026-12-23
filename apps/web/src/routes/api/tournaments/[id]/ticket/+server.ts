import { env } from "cloudflare:workers";
import { tournamentTicketResponse } from "#lib/server/tournaments/ticket.ts";
import type { RequestHandler } from "./$types";

export const POST: RequestHandler = ({ locals, params, request }) =>
  tournamentTicketResponse(request, params.id, locals.session, {
    db: env.DB,
    rooms: env.GAME_ROOM,
    queues: env.TOURNAMENT_QUEUE,
    limiter: env.TOURNAMENT_TICKET_RATE_LIMITER,
  });
