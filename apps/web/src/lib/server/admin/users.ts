import type { GameRoomRpc } from "@tetraboard/realtime-api";
import type { ReportReason, ReportTargetKind } from "#lib/report/reasons.ts";
import type { ReportStatus } from "#lib/admin/presentation.ts";
import { deletedPlayerName } from "#lib/profile/rules.ts";
import { loadOwnProfile, loadPlayers } from "#lib/server/profile/players.ts";
import { REPORT_RETENTION_MS } from "../report/retention";

export async function findAdminRoom(
  rooms: { getByName(name: string): Pick<GameRoomRpc, "snapshot"> },
  id: string,
  db: D1Database,
) {
  const result = await rooms.getByName(id).snapshot({ playerId: null });
  if (!result.ok) return null;
  const { name, gameId, status, seats } = result.value;
  const players = seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : []));
  return {
    profiles: await loadPlayers(db, players),
    name,
    gameId,
    status,
    players,
  };
}

interface ReportSummary {
  id: string;
  reason: ReportReason;
  target_kind: ReportTargetKind;
  target_id: string;
  room_name: string | null;
  name: string | null;
  status: ReportStatus;
  created_at: number;
}

export async function findAdminAccount(db: D1Database, query: string, now: number) {
  const mergedInto = await db
    .prepare("SELECT target_account_id FROM account_merges WHERE source_account_id = ?")
    .bind(query)
    .first<string>("target_account_id");
  const id = mergedInto ?? query;
  const account = await db
    .prepare("SELECT created_at FROM accounts WHERE id = ?")
    .bind(id)
    .first<{ created_at: number }>();
  if (!account) {
    const deleted = await db
      .prepare("SELECT 1 AS deleted FROM deleted_accounts WHERE account_id = ?")
      .bind(id)
      .first<number>("deleted");
    return deleted ? { deleted: true as const, id, profile: await loadOwnProfile(db, id) } : null;
  }

  const accountIds = `SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1`;
  const reports = (column: "target_account_id" | "reporter_id") =>
    db
      .prepare(`
    SELECT id, reason, target_kind, target_id, status, created_at,
      json_extract(snapshot, '$.name') AS name,
      CASE target_kind WHEN 'room_name' THEN json_extract(snapshot, '$.name') WHEN 'chat_message' THEN json_extract(snapshot, '$.roomName') END AS room_name
    FROM reports WHERE ${column} IN (${accountIds}) AND created_at >= ?2
    ORDER BY created_at DESC, id DESC LIMIT 20
  `)
      .bind(id, now - REPORT_RETENTION_MS)
      .all<ReportSummary>();

  const [providers, matches, rooms, received, sent, profile] = await Promise.all([
    db
      .prepare("SELECT provider FROM account_identities WHERE account_id = ? ORDER BY provider")
      .bind(id)
      .all<{ provider: string }>(),
    db
      .prepare(`SELECT COUNT(DISTINCT matches.id) AS count, MAX(matches.ended_at) AS last
      FROM match_players JOIN matches ON matches.id = match_players.match_id
      WHERE match_players.account_id IN (${accountIds})
    `)
      .bind(id)
      .first<{ count: number; last: number | null }>(),
    db
      .prepare(
        `SELECT DISTINCT room_id FROM open_room_seats WHERE account_id IN (${accountIds}) ORDER BY room_id`,
      )
      .bind(id)
      .all<{ room_id: string }>(),
    reports("target_account_id"),
    reports("reporter_id"),
    loadOwnProfile(db, id),
  ]);

  const targets = await loadPlayers(
    db,
    [...received.results, ...sent.results].flatMap((row) =>
      row.target_kind === "account" ? [row.target_id] : [],
    ),
  );
  const reportName = (row: ReportSummary) =>
    row.target_kind === "account" && targets.get(row.target_id)?.name === deletedPlayerName
      ? { ...row, name: deletedPlayerName }
      : row;

  return {
    deleted: false as const,
    id,
    mergedInto,
    profile,
    createdAt: account.created_at,
    providers: providers.results.map((row) => row.provider),
    matchCount: matches?.count ?? 0,
    lastMatchAt: matches?.last ?? null,
    rooms: rooms.results.map((row) => row.room_id),
    received: received.results.map(reportName),
    sent: sent.results.map(reportName),
  };
}
