import { error, redirect } from "@sveltejs/kit";
import type { SeatOccupant } from "@tetraboard/realtime-api";
import { isShortId } from "@tetraboard/short-id";
import type { ReplayRecord } from "#lib/replay/record.ts";

interface MatchRow {
  public_id: string;
  game_id: string;
  rules_version: number;
  settings: string;
  seat_count: number;
  started_at: number;
  ended_at: number;
}

type PlayerRow = { seat: number; own: number } & (
  | { kind: "human"; account_id: string }
  | { kind: "cpu"; cpu_level: string }
);

export function matchPath(publicId: string) {
  return `/matches/${publicId}`;
}

export async function legacyMatchPath(db: D1Database, id: string) {
  const publicId = await db
    .prepare("SELECT public_id FROM matches WHERE id = ?")
    .bind(id)
    .first<string | null>("public_id");
  if (publicId === null) error(404);
  return matchPath(publicId);
}

export async function loadMatch(db: D1Database, id: string, accountId: string | null) {
  if (!isShortId(id)) redirect(301, await legacyMatchPath(db, id));
  const match = await readMatch(db, id, accountId);
  if (!match) error(404);
  return match;
}

async function readMatch(
  db: D1Database,
  publicId: string,
  accountId: string | null,
): Promise<ReplayRecord | null> {
  const [matches, players, records] = await db.batch<Record<string, unknown>>([
    db.prepare("SELECT * FROM matches WHERE public_id = ?").bind(publicId),
    db
      .prepare(`
      SELECT seat, kind, account_id, cpu_level, CASE
        WHEN account_id = ? THEN 2
        WHEN account_id IN (SELECT source_account_id FROM account_merges WHERE target_account_id = ?) THEN 1
        ELSE 0
      END AS own
      FROM match_players JOIN matches ON match_id = id
      WHERE public_id = ?
      ORDER BY seat
    `)
      .bind(accountId, accountId, publicId),
    db
      .prepare(`
      SELECT events FROM match_events JOIN matches ON match_id = id WHERE public_id = ?
    `)
      .bind(publicId),
  ]);
  const match = matches?.results[0] as unknown as MatchRow | undefined;
  if (!match) return null;
  const rows = (players?.results ?? []) as unknown as PlayerRow[];
  const viewer = rows.find(({ own }) => own === 2) ?? rows.find(({ own }) => own === 1);
  const record = {
    publicId: match.public_id,
    gameId: match.game_id,
    rulesVersion: match.rules_version,
    seatCount: match.seat_count,
    startedAt: match.started_at,
    endedAt: match.ended_at,
    viewerSeat: viewer?.seat ?? null,
  };

  try {
    const settings: unknown = JSON.parse(match.settings);
    const events: unknown = JSON.parse(String(records?.results[0]?.events));
    const occupants: SeatOccupant[] = rows.map((row) =>
      row.kind === "human"
        ? { kind: "human", playerId: row.account_id }
        : { kind: "cpu", level: JSON.parse(row.cpu_level) },
    );
    if (
      !Array.isArray(events) ||
      rows.length !== match.seat_count ||
      rows.some((row, seat) => row.seat !== seat)
    ) {
      throw new Error("棋譜の形式が正しくありません");
    }
    return { ...record, settings, events, players: occupants };
  } catch {
    return { ...record, settings: null, events: [], players: [] };
  }
}
