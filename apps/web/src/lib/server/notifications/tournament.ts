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
    .prepare(`
    INSERT INTO notifications (account_id, kind, created_at, tournament_id, rank, tied, units, games, entrants)
    SELECT a.id, 'tournament', ?2, ?1, r.value ->> 'rank', r.value ->> 'tied',
      r.value ->> 'units', r.value ->> 'games', ?3
    FROM json_each(?4) r JOIN accounts a ON a.id = r.value ->> 'accountId'
    LEFT JOIN notification_state s ON s.account_id = a.id
    WHERE COALESCE(s.tournaments, 1) = 1
    ON CONFLICT (account_id, tournament_id) WHERE kind = 'tournament' DO NOTHING
  `)
    .bind(tournamentId, createdAt, entrants, JSON.stringify(results));
}
