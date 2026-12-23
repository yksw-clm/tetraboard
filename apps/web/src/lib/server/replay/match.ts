import { error, redirect } from "@sveltejs/kit";
import type { SeatOccupant } from "@tetraboard/realtime-api";
import { isShortId } from "@tetraboard/short-id";
import type { ReplayRecord } from "#lib/replay/record.ts";

import type { Appearance } from "#lib/appearance/catalog.ts";
import { appearanceStatement, readAppearanceRow } from "#lib/server/appearance/read.ts";
import { isPremium } from "#lib/server/premium/entitlement.ts";
import { publicMatchPlayersStatement, readPlayers } from "#lib/server/profile/players.ts";

interface MatchRow {
  public_id: string;
  origin: ReplayRecord["origin"];
  game_id: string;
  rules_version: number;
  settings: string;
  seat_count: number;
  started_at: number;
  ended_at: number;
}

type PlayerRow = { seat: number; rank: number; team: number | null } & (
  | { kind: "human"; account_id: string }
  | { kind: "cpu"; cpu_level: string }
);

export function matchPath(publicId: string, step?: string | null) {
  return step ? `/matches/${publicId}?step=${step}` : `/matches/${publicId}`;
}

/**
 * 旧版の対局の ID から、公開 ID の URL を作る。旧版の掲示板が付けた局面の番号（`?position=`）は、
 * 開く手（`?step=`）に移す（ADR 0047 の決定 2）。
 */
export async function legacyMatchPath(db: D1Database, id: string, url: URL) {
  const publicId = await db
    .prepare("SELECT public_id FROM matches WHERE id = ?")
    .bind(id)
    .first<string | null>("public_id");
  if (publicId === null) error(404);
  const position = url.searchParams.get("position");
  return matchPath(publicId, position !== null && /^\d+$/.test(position) ? position : null);
}

export async function loadMatch(db: D1Database, id: string, accountId: string | null, url: URL) {
  if (!isShortId(id)) redirect(301, await legacyMatchPath(db, id, url));
  const match = await readMatch(db, id, accountId);
  if (!match) error(404);
  return match;
}

export async function readMatch(
  db: D1Database,
  publicId: string,
  accountId: string | null,
): Promise<(ReplayRecord & { appearance: Appearance }) | null> {
  const [matches, players, records, profileRows, appearanceRows] = await db.batch<
    Record<string, unknown>
  >([
    db.prepare("SELECT * FROM matches WHERE public_id = ?").bind(publicId),
    db
      .prepare(`
      SELECT p.seat, p.kind, p.cpu_level, p.rank, p.team,
        COALESCE(m.target_account_id, p.account_id) AS account_id
      FROM match_players AS p
      JOIN matches ON p.match_id = matches.id
      LEFT JOIN account_merges AS m ON m.source_account_id = p.account_id
      WHERE matches.public_id = ?
      ORDER BY p.seat
    `)
      .bind(publicId),
    db
      .prepare(`
      SELECT events FROM match_events JOIN matches ON match_id = id WHERE public_id = ?
    `)
      .bind(publicId),
    publicMatchPlayersStatement(db, publicId),
    ...(accountId === null ? [] : [appearanceStatement(db, accountId)]),
  ]);
  const match = matches?.results[0] as unknown as MatchRow | undefined;
  if (!match) return null;
  const rows = (players?.results ?? []) as unknown as PlayerRow[];
  // 統合したゲストの席は、統合先の内部 ID で読む（ADR 0029）。本人の席もその ID で探す。
  const viewer =
    accountId === null
      ? undefined
      : rows.find((row) => row.kind === "human" && row.account_id === accountId);
  const now = Date.now();
  const appearanceRow = appearanceRows?.results[0] as Parameters<typeof readAppearanceRow>[0];
  const record = {
    publicId: match.public_id,
    origin: match.origin,
    gameId: match.game_id,
    rulesVersion: match.rules_version,
    seatCount: match.seat_count,
    startedAt: match.started_at,
    endedAt: match.ended_at,
    viewerSeat: viewer?.seat ?? null,
    viewerPremium: isPremium(appearanceRow?.premium_until ?? null, now),
    appearance: readAppearanceRow(appearanceRow, now),
    placements: rows.map(({ seat, rank, team }) =>
      team === null ? { seat, rank } : { seat, rank, team },
    ),
  };

  const profiles = readPlayers(profileRows?.results ?? []);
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
      (match.origin === "room" && events.some((event) => event?.type === "legacyEnded")) ||
      rows.length !== match.seat_count ||
      rows.some((row, seat) => row.seat !== seat)
    ) {
      throw new Error("棋譜の形式が正しくありません");
    }
    return { ...record, settings, events, players: occupants, profiles };
  } catch {
    return { ...record, settings: null, events: [], players: [] };
  }
}
