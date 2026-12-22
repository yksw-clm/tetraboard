import { clientAddress } from "@tetraboard/client-address";
import { eloPolicy, isRatedOpen, skillPolicy } from "@tetraboard/rating/public";
import { blockingRatedEntry, resolveRatedEntries } from "@tetraboard/rating-store";
import type { GameRoomRpc, MatchQueueRpc, RatedTicketInput } from "@tetraboard/realtime-api";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { Session } from "../account/session";

interface TicketDeps {
  db: D1Database;
  rooms: { getByName(name: string): Pick<GameRoomRpc, "ratedEntryStatus"> };
  queues: { getByName(name: string): Pick<MatchQueueRpc, "issueTicket"> };
  limiter: RateLimit;
}

const headers = { "Cache-Control": "no-store" };

function error(code: string, status: number) {
  return Response.json({ error: { code } }, { status, headers });
}

export async function ratedTicketResponse(
  request: Request,
  gameId: string,
  session: Session | null,
  { db, rooms, queues, limiter }: TicketDeps,
): Promise<Response> {
  const game = lobbyGame(gameId);
  if (!game || game.rating === "none" || !isRatedOpen(gameId)) return error("rated_closed", 404);
  if (!session) return error("unauthenticated", 401);
  const { accountId } = session;
  const identity = await db
    .prepare("SELECT 1 FROM account_identities WHERE account_id = ? LIMIT 1")
    .bind(accountId)
    .first();
  if (!identity) return error("login_required", 403);

  const { success } = await limiter.limit({
    key: `rated-ticket:${clientAddress(request) ?? "unknown"}`,
  });
  if (!success)
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });

  const entries = await resolveRatedEntries(db, accountId, {
    now: Date.now(),
    askRoom: (roomId, id) => rooms.getByName(roomId).ratedEntryStatus({ accountId: id }),
  });
  const blocked = blockingRatedEntry(entries, gameId);
  if (blocked) {
    return Response.json(
      { error: "rated_in_progress", roomId: blocked.roomId, status: blocked.status },
      { status: 409, headers },
    );
  }

  const current = await db
    .prepare("SELECT rating, sigma, games FROM ratings WHERE account_id = ? AND game_id = ?")
    .bind(accountId, gameId)
    .first<RatedTicketInput["rating"]>();
  const rating =
    current ??
    (game.rating === "elo"
      ? { rating: eloPolicy.initialRating, sigma: null, games: 0 }
      : { rating: skillPolicy.mu, sigma: skillPolicy.sigma, games: 0 });
  const issued = await queues.getByName("rated").issueTicket({ gameId, accountId, rating });
  return issued.ok
    ? Response.json(issued.value, { status: 201, headers })
    : error(issued.error.code, 404);
}
