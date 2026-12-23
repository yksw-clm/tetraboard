import { logError } from "@tetraboard/error-log";

export interface Statement<S> {
  bind(...values: unknown[]): S;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface Database<S extends Statement<S>> {
  prepare(query: string): S;
}

export const playingSeatGraceMs = 60_000;
export const playingSeatStaleMs = 12 * 60 * 60 * 1000;

export function claimPlayingSeatStatements<S extends Statement<S>>(
  db: Database<S>,
  {
    roomId,
    matchId,
    accountIds,
    now,
    replaceRoom,
  }: {
    roomId: string;
    matchId: string;
    accountIds: readonly string[];
    now: number;
    replaceRoom: boolean;
  },
): S[] {
  return [
    ...(replaceRoom ? [releasePlayingSeatsStatement(db, { roomId })] : []),
    ...accountIds.map((id) =>
      db
        .prepare(
          `INSERT INTO playing_seats (account_id, room_id, match_id, created_at)
       SELECT ?1, ?2, ?3, ?4
       WHERE NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)
         AND NOT EXISTS (
           SELECT 1 FROM account_suspensions
           WHERE account_id = ?1 AND (ends_at IS NULL OR ends_at > ?4)
         )`,
        )
        .bind(id, roomId, matchId, now),
    ),
  ];
}

export function releasePlayingSeatsStatement<S extends Statement<S>>(
  db: Database<S>,
  {
    roomId,
    matchId,
    accountIds,
  }: {
    roomId: string;
    matchId?: string;
    accountIds?: readonly string[];
  },
): S {
  const match = matchId === undefined ? "" : " AND match_id IN (?, '')";
  const accounts =
    accountIds === undefined ? "" : " AND account_id IN (SELECT value FROM json_each(?))";
  return db
    .prepare("DELETE FROM playing_seats WHERE room_id = ?" + match + accounts)
    .bind(
      roomId,
      ...(matchId === undefined ? [] : [matchId]),
      ...(accountIds === undefined ? [] : [JSON.stringify(accountIds)]),
    );
}

export interface PlayingSeat {
  roomId: string;
  createdAt: number;
}

export interface PlayingSeatRow {
  account_id: string;
  room_id: string;
  created_at: number;
}

interface ResolveOptions {
  now: number;
  askRoom: (roomId: string, accountId: string) => Promise<boolean>;
}

export const playingSeatColumns = "room_id, created_at";
export const playingSeatForAccountSql = `SELECT ${playingSeatColumns} FROM playing_seats WHERE account_id = ?1`;

export function playingSeatsStatement<S extends Statement<S>>(
  db: Database<S>,
  accountIds: readonly string[],
): S {
  return db
    .prepare(
      `SELECT account_id, ${playingSeatColumns} FROM playing_seats WHERE account_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(accountIds));
}

export async function resolvePlayingSeat<S extends Statement<S>>(
  db: Database<S>,
  row: PlayingSeatRow,
  { now, askRoom }: ResolveOptions,
): Promise<PlayingSeat | null> {
  const { account_id: accountId, room_id: roomId, created_at: createdAt } = row;
  if (now - createdAt <= playingSeatGraceMs) return { roomId, createdAt };
  try {
    if (await askRoom(roomId, accountId)) return { roomId, createdAt };
  } catch {
    logError("playing_seat_check_failed", { roomId });
    if (now - createdAt <= playingSeatStaleMs) return { roomId, createdAt };
  }
  await db
    .prepare("DELETE FROM playing_seats WHERE account_id = ? AND room_id = ? AND created_at = ?")
    .bind(accountId, roomId, createdAt)
    .run();
  return null;
}

export async function resolvePlayingSeats<S extends Statement<S>>(
  db: Database<S>,
  accountIds: readonly string[],
  options: ResolveOptions,
): Promise<Map<string, PlayingSeat>> {
  if (accountIds.length === 0) return new Map();
  const { results } = await playingSeatsStatement(db, accountIds).all<PlayingSeatRow>();
  const seats = await Promise.all(
    results.map(async (row) => {
      const seat = await resolvePlayingSeat(db, row, options);
      return seat === null ? [] : [[row.account_id, seat] as const];
    }),
  );
  return new Map(seats.flat());
}

export function isUniqueConflict(error: unknown): boolean {
  return error instanceof Error && error.message.includes("UNIQUE constraint failed");
}

export function waitingSeatsStatement<S extends Statement<S>>(
  db: Database<S>,
  accountIds: readonly string[],
  exceptRoomId: string,
): S {
  return db
    .prepare(
      `SELECT s.room_id, s.account_id FROM open_room_seats s
     JOIN open_rooms r ON r.room_id = s.room_id
     WHERE r.status = 'waiting' AND s.room_id != ? AND s.account_id IN (SELECT value FROM json_each(?))`,
    )
    .bind(exceptRoomId, JSON.stringify(accountIds));
}

export function hasWaitingSeatStatement<S extends Statement<S>>(
  db: Database<S>,
  accountId: string,
): S {
  return db
    .prepare(
      `SELECT EXISTS (
       SELECT 1 FROM open_room_seats s JOIN open_rooms r ON r.room_id = s.room_id
       WHERE r.status = 'waiting' AND s.account_id = ?
     ) AS waiting`,
    )
    .bind(accountId);
}

export function releaseInactivePlayingSeatsStatement<S extends Statement<S>>(
  db: Database<S>,
  {
    roomId,
    matchId,
    activeAccountIds,
  }: {
    roomId: string;
    matchId: string;
    activeAccountIds: readonly string[];
  },
): S {
  return db
    .prepare(
      `DELETE FROM playing_seats WHERE room_id = ? AND match_id IN (?, '')
     AND account_id NOT IN (SELECT value FROM json_each(?))`,
    )
    .bind(roomId, matchId, JSON.stringify(activeAccountIds));
}
