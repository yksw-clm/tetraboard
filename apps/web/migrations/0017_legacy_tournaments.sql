CREATE TABLE legacy_tournaments (
  id TEXT PRIMARY KEY NOT NULL, -- 旧版の tournaments.key
  name TEXT NOT NULL,
  game_id TEXT NOT NULL CHECK (game_id IN ('four-shogi', 'four-reversi', 'four-gomoku')),
  starts_at INTEGER, -- UNIX ミリ秒
  ends_at INTEGER,
  finalized_at INTEGER NOT NULL
) STRICT;

CREATE TABLE legacy_tournament_results (
  tournament_id TEXT NOT NULL REFERENCES legacy_tournaments(id),
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  points_units INTEGER NOT NULL CHECK (points_units >= 0), -- 旧版と同じ単位。12 で 1 点
  games INTEGER NOT NULL CHECK (games >= 1),
  PRIMARY KEY (tournament_id, account_id)
) STRICT;
