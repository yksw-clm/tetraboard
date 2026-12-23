import { TOURNAMENT_RESULT_NOTIFICATIONS_SQL } from "@tetraboard/tournament";

type Result = { accountId: string; rank: number; tied: boolean; units: number; games: number };

export function tournamentResultNotifications(
  db: D1Database,
  {
    tournamentId,
    createdAt,
    entrants,
    results,
  }: { tournamentId: string; createdAt: number; entrants: number; results: readonly Result[] },
): D1PreparedStatement {
  return db
    .prepare(TOURNAMENT_RESULT_NOTIFICATIONS_SQL)
    .bind(tournamentId, createdAt, entrants, JSON.stringify(results), null);
}
