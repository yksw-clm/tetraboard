CREATE TABLE match_tallies (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  period TEXT NOT NULL,
  matches INTEGER NOT NULL,
  wins INTEGER NOT NULL,
  knockouts INTEGER NOT NULL,
  matches_at INTEGER,
  wins_at INTEGER,
  knockouts_at INTEGER,
  PRIMARY KEY (account_id, game_id, period)
) STRICT, WITHOUT ROWID;

-- WITHOUT ROWID では索引の末尾に主キーの account_id が入り、同じ数と時刻の人も内部 ID 順になる。
CREATE INDEX match_tallies_matches ON match_tallies(game_id, period, matches DESC, matches_at)
  WHERE matches > 0;
CREATE INDEX match_tallies_wins ON match_tallies(game_id, period, wins DESC, wins_at)
  WHERE wins > 0;
CREATE INDEX match_tallies_knockouts ON match_tallies(game_id, period, knockouts DESC, knockouts_at)
  WHERE knockouts > 0;

ALTER TABLE matches ADD COLUMN tallied INTEGER NOT NULL DEFAULT 0;
CREATE INDEX matches_pending_tally ON matches(id) WHERE tallied = 0;

-- packages/match-tallies の tallyStatements("all") と同じ文。
WITH own_seats AS (
  SELECT COALESCE(merges.target_account_id, p.account_id) AS account_id,
    p.match_id, MIN(p.seat) AS seat
  FROM (SELECT id FROM matches WHERE tallied = 0) pending
  CROSS JOIN match_players p ON p.match_id = pending.id
  LEFT JOIN account_merges merges ON merges.source_account_id = p.account_id
  WHERE p.kind = 'human'
  GROUP BY 1, p.match_id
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
)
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
  knockouts_at = COALESCE(MAX(match_tallies.knockouts_at, excluded.knockouts_at), match_tallies.knockouts_at, excluded.knockouts_at);

UPDATE matches SET tallied = 1 WHERE tallied = 0;
