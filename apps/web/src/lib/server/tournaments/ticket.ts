import { clientAddress } from "@tetraboard/client-address";
import {
  hasWaitingSeatStatement,
  playingSeatsStatement,
  resolvePlayingSeat,
  type PlayingSeatRow,
} from "@tetraboard/playing-seats";
import { skillPolicy } from "@tetraboard/rating/public";
import type { GameRoomRpc, TournamentQueueRpc } from "@tetraboard/realtime-api";
import { entryClosesAt, parseTournamentSettings } from "@tetraboard/tournament";
import type { Session } from "../account/session";

interface TicketDeps {
  db: D1Database;
  rooms: { getByName(name: string): Pick<GameRoomRpc, "isPlaying"> };
  queues: { getByName(name: string): Pick<TournamentQueueRpc, "issueTicket"> };
  limiter: RateLimit;
}

type TournamentRow = {
  id: string;
  game_id: string;
  starts_at: number;
  ends_at: number;
  cancelled_at: number | null;
  finalized_at: number | null;
  settings: string;
};

const headers = { "Cache-Control": "no-store" };

function error(code: string, status: number) {
  return Response.json({ error: { code } }, { status, headers });
}

async function hashAddress(address: string | null) {
  if (address === null) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(address));
  return Array.from(new Uint8Array(digest, 0, 8), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

export async function tournamentTicketResponse(
  request: Request,
  number: string,
  session: Session | null,
  { db, rooms, queues, limiter }: TicketDeps,
): Promise<Response> {
  if (!session) return error("unauthenticated", 401);
  if (session.suspension) return error("account_suspended", 403);
  const address = clientAddress(request);
  const { success } = await limiter.limit({ key: `tournament-ticket:${address ?? "unknown"}` });
  if (!success)
    return new Response(null, { status: 429, headers: { ...headers, "Retry-After": "60" } });
  if (!/^[1-9]\d*$/.test(number) || !Number.isSafeInteger(Number(number)))
    return error("tournament_closed", 404);

  const { accountId } = session;
  const [tournamentRows, playing, waiting, ratings] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT * FROM tournaments WHERE number = ?").bind(Number(number)),
    playingSeatsStatement(db, [accountId]),
    hasWaitingSeatStatement(db, accountId),
    db
      .prepare(
        "SELECT r.rating FROM ratings r JOIN tournaments t ON t.game_id = r.game_id WHERE t.number = ? AND r.account_id = ?",
      )
      .bind(Number(number), accountId),
  ]);
  const row = tournamentRows?.results[0] as TournamentRow | undefined;
  const now = Date.now();
  if (
    !row ||
    row.cancelled_at !== null ||
    row.finalized_at !== null ||
    now < row.starts_at ||
    now >= entryClosesAt(row.starts_at, row.ends_at)
  )
    return error("tournament_closed", 404);
  const settings = parseTournamentSettings(row.settings);
  if (!settings) return error("tournament_closed", 404);

  const mark = playing?.results[0] as unknown as PlayingSeatRow | undefined;
  const seat =
    mark &&
    (await resolvePlayingSeat(db, mark, {
      now,
      askRoom: (roomId, playerId) => rooms.getByName(roomId).isPlaying({ playerId }),
    }));
  if (seat)
    return Response.json(
      { error: { code: "playing_elsewhere" }, roomId: seat.roomId },
      { status: 409, headers },
    );

  const issued = await queues.getByName(row.id).issueTicket({
    tournament: {
      id: row.id,
      gameId: row.game_id,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      settings,
    },
    accountId,
    session: session.tokenHash,
    mu: (ratings?.results[0]?.rating as number | undefined) ?? skillPolicy.mu,
    addressKey: await hashAddress(address),
  });
  if (!issued.ok) return error(issued.error.code, 404);
  return Response.json(
    { ...issued.value, tournamentId: row.id, waitingRoom: Boolean(waiting?.results[0]?.waiting) },
    { status: 201, headers },
  );
}
