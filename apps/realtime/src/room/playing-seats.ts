import type { DecideContext, Seat } from "@tetraboard/game-core";
import { hasActiveSeat, isStarted, ratedEntryStatus, type LoadedRoom } from "./room.ts";
import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import {
  claimPlayingSeatStatements,
  isUniqueConflict,
  releasePlayingSeatsStatement,
  resolvePlayingSeats,
  waitingSeatsStatement,
  type PlayingSeat,
} from "@tetraboard/playing-seats";
import { releaseRoomEntriesStatement } from "@tetraboard/rating-store";

export function askPlayingRoom(roomId: string, playerId: string): Promise<boolean> {
  return exports.GameRoom.getByName(roomId).isPlaying({ playerId });
}

export function releaseRatedRoom(db: D1Database, roomId: string) {
  return db.batch([
    releaseRoomEntriesStatement(db, roomId),
    releasePlayingSeatsStatement(db, { roomId }),
  ]);
}

export function formationSeatsStatement(db: D1Database, roomId: string) {
  return db
    .prepare("SELECT account_id FROM playing_seats WHERE room_id = ? AND match_id = ''")
    .bind(roomId);
}

export async function refreshFormationSeats(
  db: D1Database,
  roomId: string,
  accountIds: string[],
): Promise<
  | { kind: "ready" }
  | { kind: "release"; deleted: string[] }
  | { kind: "blocked"; blocked: Map<string, PlayingSeat> }
> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const now = Date.now();
    const { results } = await db
      .prepare(
        `UPDATE playing_seats SET created_at = ?
         WHERE room_id = ? AND match_id = '' AND account_id IN (SELECT value FROM json_each(?))
         RETURNING account_id`,
      )
      .bind(now, roomId, JSON.stringify(accountIds))
      .all<{ account_id: string }>();
    const missing = accountIds.filter((id) => !results.some((row) => row.account_id === id));
    if (missing.length === 0) return { kind: "ready" };
    try {
      const inserts = await db.batch(
        claimPlayingSeatStatements(db, {
          roomId,
          matchId: "",
          accountIds: missing,
          now,
          replaceRoom: false,
        }),
      );
      const deleted = missing.filter((_, index) => inserts[index]?.meta.changes === 0);
      return deleted.length ? { kind: "release", deleted } : { kind: "ready" };
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
      const blocked = await resolvePlayingSeats(db, missing, {
        now: Date.now(),
        askRoom: askPlayingRoom,
      });
      for (const [id, seat] of blocked) {
        if (seat.roomId === roomId) blocked.delete(id);
      }
      if (blocked.size) return { kind: "blocked", blocked };
    }
  }
  return { kind: "release", deleted: [] };
}

export async function claimRoomSeats(
  db: D1Database,
  roomId: string,
  matchId: string,
  accountIds: string[],
  timeoutMs: number,
): Promise<{ claimed: string[] | null; blocked: string[] } | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("playing seats claim timeout")), timeoutMs);
      });
      const [, ...inserts] = await Promise.race([
        db.batch(
          claimPlayingSeatStatements(db, {
            roomId,
            matchId,
            accountIds,
            now: Date.now(),
            replaceRoom: true,
          }),
        ),
        timeout,
      ]);
      return {
        claimed: accountIds.filter((_, index) => inserts[index]?.meta.changes === 1),
        blocked: [],
      };
    } catch (error) {
      if (!isUniqueConflict(error)) {
        logError("playing_seats_claim_failed", { roomId, matchId }, error);
        return { claimed: null, blocked: [] };
      }
    } finally {
      clearTimeout(timer);
    }
    const live = await resolvePlayingSeats(db, accountIds, {
      now: Date.now(),
      askRoom: askPlayingRoom,
    });
    const blocked = [...live].flatMap(([id, seat]) => (seat.roomId === roomId ? [] : [id]));
    if (blocked.length) return { claimed: null, blocked };
  }
  return null;
}

export async function leaveOtherWaitingRooms(
  db: D1Database,
  roomId: string,
  accountIds: readonly string[],
): Promise<void> {
  try {
    const { results } = await waitingSeatsStatement(db, accountIds, roomId).all<{
      room_id: string;
      account_id: string;
    }>();
    await Promise.all(
      results.map(async ({ room_id, account_id }) => {
        try {
          await exports.GameRoom.getByName(room_id).leaveWaiting({ playerId: account_id });
        } catch (error) {
          logError("waiting_seat_release_failed", { roomId: room_id }, error);
        }
      }),
    );
  } catch (error) {
    logError("waiting_seat_release_failed", { roomId }, error);
  }
}

/** 待ち行列や待ち合わせが組んで印を書いたルーム（レート戦、大会）。始めるときに印を書かない。 */
export function hasFixedPlayingSeats(room: LoadedRoom): boolean {
  return room.fixed !== null;
}

export function isPlayingBeforeStart(
  room: LoadedRoom,
  accountId: string,
  ctx: DecideContext,
): boolean {
  return hasFixedPlayingSeats(room) && ratedEntryStatus(room, accountId, false, ctx) === "playing";
}

export function activePlayingAccount(
  room: LoadedRoom,
  index: Seat,
  ctx: DecideContext,
): string | null {
  const player = room.matchPlayers[index];
  const occupant = room.seats[index];
  return player?.kind === "human" &&
    occupant?.kind === "human" &&
    player.playerId === occupant.playerId &&
    hasActiveSeat(room, index, ctx)
    ? player.playerId
    : null;
}

export function hasNewPlayingDeparture(
  previous: LoadedRoom | null,
  room: LoadedRoom,
  ctx: DecideContext,
): boolean {
  return (
    previous !== null &&
    isStarted(room) &&
    room.matchPlayers.some(
      (_, index) =>
        activePlayingAccount(room, index, ctx) === null &&
        activePlayingAccount(previous, index, ctx) !== null,
    )
  );
}
