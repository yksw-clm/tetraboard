const tallyInsert = `
INSERT INTO match_tallies (
  account_id, game_id, period, matches, wins, knockouts, matches_at, wins_at, knockouts_at
)
SELECT account_id, game_id, CASE WHEN monthly = 1 THEN month ELSE 'all' END AS period, COUNT(*), SUM(win), SUM(knockouts),
  MAX(ended_at), MAX(CASE WHEN win = 1 THEN ended_at END),
  MAX(CASE WHEN knockouts > 0 THEN ended_at END)
FROM records
CROSS JOIN (SELECT 0 AS monthly UNION ALL SELECT 1)
WHERE true
GROUP BY account_id, game_id, period
ON CONFLICT (account_id, game_id, period) DO UPDATE SET
  matches = match_tallies.matches + excluded.matches,
  wins = match_tallies.wins + excluded.wins,
  knockouts = match_tallies.knockouts + excluded.knockouts,
  matches_at = MAX(match_tallies.matches_at, excluded.matches_at),
  wins_at = COALESCE(MAX(match_tallies.wins_at, excluded.wins_at), match_tallies.wins_at, excluded.wins_at),
  knockouts_at = COALESCE(MAX(match_tallies.knockouts_at, excluded.knockouts_at), match_tallies.knockouts_at, excluded.knockouts_at);`;

function insertTallies(ownSeats: string): string {
  return `WITH own_seats AS (${ownSeats}
), records AS (
  SELECT own.account_id, m.game_id, m.ended_at,
    strftime('%Y-%m', m.ended_at / 1000 + 32400, 'unixepoch') AS month,
    (p.rank = 1 AND (
      SELECT MIN(rank) < MAX(rank) FROM match_players WHERE match_id = m.id
    )) AS win,
    COALESCE(p.knockouts, 0) AS knockouts
  FROM own_seats own
  JOIN accounts a ON a.id = own.account_id
  JOIN matches m ON m.id = own.match_id
  JOIN match_players p ON p.match_id = own.match_id AND p.seat = own.seat
  WHERE NOT EXISTS (
    SELECT 1 FROM match_players WHERE match_id = m.id AND team IS NOT NULL
  ) AND (
    m.rated = 1 OR m.tournament_id IS NOT NULL OR NOT EXISTS (
      SELECT 1 FROM match_players WHERE match_id = m.id AND kind = 'cpu'
    )
  )
)${tallyInsert}`;
}

/** 集計の表に足す文と、足した印を付ける文（ADR 0187 の決定 4）。"match" のときは ?1 に対局の ID を渡す。 */
export function tallyStatements(scope: "all" | "match"): readonly [string, string] {
  const match = scope === "match" ? " AND id = ?1" : "";
  return [
    insertTallies(`
  SELECT COALESCE(merges.target_account_id, p.account_id) AS account_id,
    p.match_id, MIN(p.seat) AS seat
  FROM (SELECT id FROM matches WHERE tallied = 0${match}) pending
  CROSS JOIN match_players p ON p.match_id = pending.id
  LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
  WHERE p.kind = 'human'
  GROUP BY 1, p.match_id`),
    `UPDATE matches SET tallied = 1 WHERE tallied = 0${match};`,
  ];
}

export function rebuildTallyStatements(): readonly string[] {
  return [
    "DELETE FROM match_tallies;",
    "UPDATE matches SET tallied = 0 WHERE tallied = 1;",
    ...tallyStatements("all"),
  ];
}

/**
 * 統合のときに統合先の行を作り直す文（ADR 0187 の決定 5）。まだ足していない局（tallied = 0）は、
 * あとの足す文で統合先に読み替えて足すので、ここでは数えない（二重に数えない）。
 */
export function mergeTallyStatements(eligible: string): readonly [string, string] {
  return [
    `DELETE FROM match_tallies WHERE account_id = ?2 AND ${eligible};`,
    insertTallies(`
  SELECT ?2 AS account_id, p.match_id, MIN(p.seat) AS seat
  FROM match_players p
  JOIN matches m ON m.id = p.match_id AND m.tallied = 1
  WHERE p.account_id IN (
    SELECT ?1 UNION ALL SELECT ?2
    UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?2
  ) AND ${eligible}
  GROUP BY p.match_id`),
  ];
}
