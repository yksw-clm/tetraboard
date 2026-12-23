import { logError } from "@tetraboard/error-log";
import type { EndSessionInput, GameRoomRpc, MatchQueueRpc } from "@tetraboard/realtime-api";
import { readAccountSeats } from "../room/account-seats";

export interface SessionSockets {
  rooms: { getByName(name: string): Pick<GameRoomRpc, "endSession"> };
  queues: { getByName(name: string): Pick<MatchQueueRpc, "endSession"> };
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

export function endSessionInBackground(
  db: D1Database,
  { rooms, queues, waitUntil }: SessionSockets,
  input: EndSessionInput,
): void {
  waitUntil(closeRoomSessions(db, rooms, input));
  waitUntil(closeQueueSession(queues, input));
}
