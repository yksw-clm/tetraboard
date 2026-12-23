import { weeklyTournamentsBetween } from "@tetraboard/tournament";

const LOOKAHEAD_MS = 14 * 24 * 60 * 60 * 1000;

export async function createWeeklyTournaments(db: D1Database, now: number): Promise<number> {
  // 開始順に流し、番号の決定も各 INSERT の中で行う。
  const statements = weeklyTournamentsBetween(now, now + LOOKAHEAD_MS).map(
    ({ gameId, startsAt, endsAt, settings }) =>
      db
        .prepare(`
        INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
        SELECT ?1, (
          SELECT coalesce(max(number), 0) + 1 FROM (
            SELECT max(number) AS number FROM tournaments
            UNION ALL
            SELECT max(number) AS number FROM legacy_tournaments
          )
        ), ?2, 'weekly', ?3, ?4, ?5, ?6
        WHERE NOT EXISTS (
          SELECT 1 FROM tournaments
          WHERE game_id = ?2 AND cancelled_at IS NULL AND starts_at < ?4 AND ends_at > ?3
        )
        ON CONFLICT (game_id, starts_at) WHERE kind = 'weekly' DO NOTHING
      `)
        .bind(crypto.randomUUID(), gameId, startsAt, endsAt, JSON.stringify(settings), now),
  );
  if (statements.length === 0) return 0;
  const results = await db.batch(statements);
  return results.reduce((count, result) => count + result.meta.changes, 0);
}
