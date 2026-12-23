import {
  NEXT_TOURNAMENT_NUMBER_SQL,
  TOURNAMENT_OVERLAP_SQL,
  TOURNAMENT_TOPICS_SQL,
  weeklyTournamentsBetween,
} from "@tetraboard/tournament";

const LOOKAHEAD_MS = 14 * 24 * 60 * 60 * 1000;

export async function createWeeklyTournaments(db: D1Database, now: number): Promise<number> {
  // 開始順に流し、番号の決定も各 INSERT の中で行う。
  const statements = weeklyTournamentsBetween(now, now + LOOKAHEAD_MS).map(
    ({ gameId, startsAt, endsAt, settings }) =>
      db
        .prepare(`
        INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, created_at)
        SELECT ?1, ${NEXT_TOURNAMENT_NUMBER_SQL}, ?2, 'weekly', ?3, ?4, ?5, ?6
        WHERE NOT EXISTS (SELECT 1 FROM tournaments WHERE ${TOURNAMENT_OVERLAP_SQL})
        ON CONFLICT (game_id, starts_at) WHERE kind = 'weekly' DO NOTHING
      `)
        .bind(crypto.randomUUID(), gameId, startsAt, endsAt, JSON.stringify(settings), now),
  );
  if (statements.length === 0) return 0;
  // 同じ batch で大会の話題も作る。前に作った回で話題のないものにも作る（ADR 0175 の決定 5）。
  const results = await db.batch([...statements, db.prepare(TOURNAMENT_TOPICS_SQL).bind(now)]);
  return results
    .slice(0, statements.length)
    .reduce((count, result) => count + result.meta.changes, 0);
}
