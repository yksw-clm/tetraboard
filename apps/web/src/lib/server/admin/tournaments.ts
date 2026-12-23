import {
  NEXT_TOURNAMENT_NUMBER_SQL,
  TOURNAMENT_OVERLAP_SQL,
  TOURNAMENT_TOPICS_SQL,
  parseTournamentSettings,
  tournamentStatus,
  weeklyTournamentsBetween,
} from "@tetraboard/tournament";
import type { SpecialTournamentInput } from "#lib/admin/tournament-input.ts";

const PAGE_SIZE = 50;
const DAY_MS = 24 * 60 * 60 * 1000;
const pending = "cancelled_at IS NULL AND finalized_at IS NULL";

const views = {
  upcoming: { where: `${pending} AND starts_at > ?3`, order: "starts_at ASC" },
  active: { where: `${pending} AND starts_at <= ?3`, order: "starts_at ASC" },
  finished: { where: "finalized_at IS NOT NULL", order: "starts_at DESC" },
  cancelled: { where: "cancelled_at IS NOT NULL", order: "cancelled_at DESC" },
};
type TournamentView = keyof typeof views;

export function parseTournamentView(value: string | null): TournamentView {
  return value !== null && Object.hasOwn(views, value) ? (value as TournamentView) : "upcoming";
}

interface TournamentSummary {
  number: number;
  gameId: string;
  kind: "weekly" | "special";
  startsAt: number;
  endsAt: number;
}

interface TournamentRow extends TournamentSummary {
  id: string;
  settings: string;
  cancelledAt: number | null;
  finalizedAt: number | null;
}

const summaryColumns = "number, game_id AS gameId, kind, starts_at AS startsAt, ends_at AS endsAt";

export async function listAdminTournaments(
  db: D1Database,
  view: TournamentView,
  page: number,
  now: number,
) {
  const { where, order } = views[view];
  const params = [PAGE_SIZE + 1, (page - 1) * PAGE_SIZE];
  if (view === "upcoming" || view === "active") params.push(now);
  const { results } = await db
    .prepare(`SELECT id, ${summaryColumns}, settings,
      cancelled_at AS cancelledAt, finalized_at AS finalizedAt
      FROM tournaments WHERE ${where} ORDER BY ${order}, number ASC LIMIT ?1 OFFSET ?2`)
    .bind(...params)
    .all<TournamentRow>();
  return {
    items: results.slice(0, PAGE_SIZE).map((row) => ({
      ...row,
      settings: parseTournamentSettings(row.settings),
      status: tournamentStatus(row, now),
    })),
    hasNext: results.length > PAGE_SIZE,
  };
}

export async function createSpecialTournament(
  db: D1Database,
  { gameId, startsAt, endsAt, timeControl }: SpecialTournamentInput,
  adminId: string,
  now: number,
) {
  const id = crypto.randomUUID();
  const slots = weeklyTournamentsBetween(startsAt - DAY_MS, endsAt).filter(
    (slot) => slot.gameId === gameId && slot.startsAt < endsAt && slot.endsAt > startsAt,
  );
  const slotConditions = slots.map(
    (_, index) =>
      `EXISTS (SELECT 1 FROM tournaments WHERE kind = 'weekly' AND game_id = ?2 AND starts_at = ?${7 + index})`,
  );
  const slotStarts = slots.map((slot) => slot.startsAt);
  const statements = [
    db
      .prepare(`
      INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
      SELECT ?1, ${NEXT_TOURNAMENT_NUMBER_SQL}, ?2, 'special', ?3, ?4, ?5, ?6
      WHERE NOT EXISTS (SELECT 1 FROM tournaments WHERE ${TOURNAMENT_OVERLAP_SQL})
      ${slotConditions.map((condition) => `AND ${condition}`).join("\n")}
      RETURNING ${summaryColumns}
    `)
      .bind(id, gameId, startsAt, endsAt, JSON.stringify({ timeControl }), now, ...slotStarts),
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, detail, created_at)
      SELECT ?1, ?2, 'create_tournament', 'tournament', id, 0,
        json_object('number', number, 'gameId', game_id, 'startsAt', starts_at, 'endsAt', ends_at,
          'timeControl', json(settings -> '$.timeControl')), ?4
      FROM tournaments WHERE id = ?3
    `)
      .bind(crypto.randomUUID(), adminId, id, now),
    // 大会の話題も同じ batch で作る（ADR 0175 の決定 5）。
    db.prepare(TOURNAMENT_TOPICS_SQL).bind(now),
    // 断った理由も同じ取引で読む。直後の中止や毎週の作成で理由が変わらないようにする。
    db
      .prepare(`
      SELECT ${summaryColumns} FROM tournaments
      WHERE NOT EXISTS (SELECT 1 FROM tournaments WHERE id = ?1)
        AND ${TOURNAMENT_OVERLAP_SQL}
      ORDER BY starts_at, number LIMIT 1
    `)
      .bind(id, gameId, startsAt, endsAt),
  ];
  if (slotStarts.length > 0) {
    statements.push(
      db
        .prepare(`
        SELECT ${summaryColumns} FROM tournaments
        WHERE NOT EXISTS (SELECT 1 FROM tournaments WHERE id = ?1)
          AND kind = 'weekly' AND game_id = ?2
          AND starts_at IN (${slotStarts.map(() => "?").join(", ")})
      `)
        .bind(id, gameId, ...slotStarts),
    );
  }

  const [created, , , overlaps, weekly] = await db.batch<TournamentSummary>(statements);
  const tournament = created.results[0];
  if (tournament) return { status: "created", id, number: tournament.number } as const;
  const conflict = overlaps.results[0];
  if (conflict) return { status: "overlap", conflict } as const;
  const slot = slots.find(
    (candidate) => !weekly?.results.some((row) => row.startsAt === candidate.startsAt),
  );
  if (slot) return { status: "weekly_slot", slot } as const;
  throw new Error("Tournament insert was skipped without a conflict");
}

export async function cancelTournament(db: D1Database, id: string, adminId: string, now: number) {
  const canCancel = `id = ?1 AND ${pending} AND starts_at > ?2`;
  const [, changed] = await db.batch<{ number: number }>([
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, detail, created_at)
      SELECT ?3, ?4, 'cancel_tournament', 'tournament', id, 0,
        json_object('number', number, 'gameId', game_id, 'startsAt', starts_at, 'endsAt', ends_at, 'kind', kind), ?2
      FROM tournaments WHERE ${canCancel}
    `)
      .bind(id, now, crypto.randomUUID(), adminId),
    db
      .prepare(`
      UPDATE tournaments SET cancelled_at = ?2 WHERE ${canCancel}
      RETURNING number
    `)
      .bind(id, now),
    // 書き込みのない大会の話題を一覧から外す（ADR 0175 の決定 5）。
    db
      .prepare(`
      UPDATE board_topics SET empty_until = ?2
      WHERE tournament_id = ?1 AND live_posts = 0
        AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?1 AND cancelled_at = ?2)
    `)
      .bind(id, now),
  ]);
  if (changed.meta.changes > 0) {
    return { status: "cancelled", number: changed.results[0].number } as const;
  }
  const row = await db
    .prepare("SELECT cancelled_at FROM tournaments WHERE id = ?")
    .bind(id)
    .first<{ cancelled_at: number | null }>();
  if (!row) return { status: "not_found" } as const;
  if (row.cancelled_at !== null) return { status: "already_cancelled" } as const;
  return { status: "started" } as const;
}
