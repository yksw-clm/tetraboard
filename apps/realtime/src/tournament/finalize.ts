import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import type { TournamentQueueInfo } from "@tetraboard/realtime-api";
import {
  parseTournamentSettings,
  TOURNAMENT_POINTS_COUNT_SQL,
  TOURNAMENT_RESULT_NOTIFICATIONS_SQL,
  TOURNAMENT_STANDINGS_SQL,
  tournamentStandings,
  type TournamentStandingsRow,
} from "@tetraboard/tournament";

const pendingFinalization = "finalized_at IS NULL AND cancelled_at IS NULL";
const readPointsCount = `SELECT ${TOURNAMENT_POINTS_COUNT_SQL} AS points`;

// ADR 0208 決定 3。点の行が増えたら、読みからやり直す。
export async function finalizeTournament(
  db: Pick<D1Database, "prepare" | "batch">,
  { id, gameId }: Pick<TournamentQueueInfo, "id" | "gameId">,
  now: number,
): Promise<boolean> {
  const standings = db.prepare(TOURNAMENT_STANDINGS_SQL).bind(id, now);
  const count = db.prepare(readPointsCount).bind(id);
  const knockouts = gameId === "four-shogi";
  for (let attempt = 0; attempt < 3; attempt++) {
    const [rows, counts] = await db.batch<TournamentStandingsRow | { points: number }>([
      standings,
      count,
    ]);
    const { points } = counts!.results[0] as { points: number };
    const ranked = tournamentStandings(rows!.results as TournamentStandingsRow[], { knockouts });
    const results = ranked.map((row, index) => ({
      accountId: row.playerId,
      rank: row.rank,
      units: row.units,
      games: row.games,
      rankSum: row.rankSum,
      knockouts: knockouts ? row.knockouts : null,
      places: row.places,
      tied: row.rank === ranked[index - 1]?.rank || row.rank === ranked[index + 1]?.rank,
    }));
    const json = JSON.stringify(results);
    const [updated] = await db.batch([
      db
        .prepare(`
        UPDATE tournaments SET finalized_at = ?2
        WHERE id = ?1 AND ${pendingFinalization} AND ends_at <= ?2 AND ${TOURNAMENT_POINTS_COUNT_SQL} = ?3
      `)
        .bind(id, now, points),
      db
        .prepare(`
        INSERT INTO tournament_results (
          tournament_id, account_id, rank, units, games, rank_sum, knockouts,
          firsts, seconds, thirds, fourths
        )
        SELECT ?1, r.value ->> 'accountId', r.value ->> 'rank', r.value ->> 'units',
          r.value ->> 'games', r.value ->> 'rankSum', r.value ->> 'knockouts',
          r.value ->> '$.places[0]', r.value ->> '$.places[1]',
          r.value ->> '$.places[2]', r.value ->> '$.places[3]'
        FROM json_each(?4) r
        WHERE changes() > 0 AND ${TOURNAMENT_POINTS_COUNT_SQL} = ?3
          AND EXISTS (SELECT 1 FROM tournaments WHERE id = ?1 AND finalized_at = ?2)
        ON CONFLICT (tournament_id, account_id) DO NOTHING
      `)
        .bind(id, now, points, json),
      db.prepare(TOURNAMENT_RESULT_NOTIFICATIONS_SQL).bind(id, now, results.length, json, points),
    ]);
    if (updated!.meta.changes > 0) return true;

    const current = await db
      .prepare(`
      SELECT finalized_at, cancelled_at, ${TOURNAMENT_POINTS_COUNT_SQL} AS points
      FROM tournaments WHERE id = ?1
    `)
      .bind(id)
      .first<{ finalized_at: number | null; cancelled_at: number | null; points: number }>();
    if (!current || current.finalized_at !== null || current.cancelled_at !== null) return true;
    if (current.points === points) return false;
  }
  return false;
}

export async function checkEndedTournaments(db: D1Database, now: number): Promise<void> {
  const { results } = await db
    .prepare(`
    SELECT id, game_id AS gameId, starts_at AS startsAt, ends_at AS endsAt, settings
    FROM tournaments WHERE ${pendingFinalization} AND ends_at <= ?1
  `)
    .bind(now)
    .all<Omit<TournamentQueueInfo, "settings"> & { settings: string }>();
  for (const { settings: encoded, ...row } of results) {
    try {
      const settings = parseTournamentSettings(encoded);
      if (!settings) throw new Error("大会の設定を読めない");
      await exports.TournamentQueue.getByName(row.id).checkFinalization({ ...row, settings });
    } catch (error) {
      logError("background_failed", { entry: "checkEndedTournaments" }, error);
    }
  }
}
