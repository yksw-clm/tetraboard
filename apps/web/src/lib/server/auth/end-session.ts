import { logError } from "@tetraboard/error-log";
import type {
  EndSessionInput,
  GameRoomRpc,
  MatchQueueRpc,
  TournamentQueueRpc,
} from "@tetraboard/realtime-api";
import { readAccountSeats } from "../room/account-seats";

export interface SessionSockets {
  rooms: { getByName(name: string): Pick<GameRoomRpc, "endSession"> };
  queues: { getByName(name: string): Pick<MatchQueueRpc, "endSession"> };
  tournaments: { getByName(name: string): Pick<TournamentQueueRpc, "endSession"> };
  waitUntil(promise: Promise<void>): void;
}

async function closeRoomSessions(
  db: D1Database,
  rooms: SessionSockets["rooms"],
  input: EndSessionInput,
) {
  let seats: Awaited<ReturnType<typeof readAccountSeats>>;
  try {
    seats = await readAccountSeats(db, input.playerId);
  } catch {
    logError("logout_end_session_failed", { entry: "readAccountSeats" });
    return;
  }
  await Promise.all(
    seats.map(async ({ room_id: roomId }) => {
      try {
        await rooms.getByName(roomId).endSession(input);
      } catch {
        logError("logout_end_session_failed", { roomId });
      }
    }),
  );
}

async function closeQueueSession(queues: SessionSockets["queues"], input: EndSessionInput) {
  try {
    await queues.getByName("rated").endSession(input);
  } catch {
    logError("logout_end_session_failed", { entry: "MatchQueue.endSession" });
  }
}

async function closeTournamentSessions(
  db: D1Database,
  tournaments: SessionSockets["tournaments"],
  input: EndSessionInput,
) {
  let active: { id: string }[];
  try {
    const { results } = await db
      .prepare(
        "SELECT id FROM tournaments WHERE cancelled_at IS NULL AND starts_at <= ?1 AND ends_at > ?1",
      )
      .bind(Date.now())
      .all<{ id: string }>();
    active = results;
  } catch {
    logError("logout_end_session_failed", { entry: "readActiveTournaments" });
    return;
  }
  await Promise.all(
    active.map(async ({ id }) => {
      try {
        await tournaments.getByName(id).endSession(input);
      } catch {
        logError("logout_end_session_failed", { entry: "TournamentQueue.endSession" });
      }
    }),
  );
}

export function endSessionInBackground(
  db: D1Database,
  { rooms, queues, tournaments, waitUntil }: SessionSockets,
  input: EndSessionInput,
): void {
  waitUntil(closeRoomSessions(db, rooms, input));
  waitUntil(closeQueueSession(queues, input));
  waitUntil(closeTournamentSessions(db, tournaments, input));
}
