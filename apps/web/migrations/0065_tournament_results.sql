-- 確定の時点の成績。退会しても残す（ADR 0208 決定 4）。
CREATE TABLE tournament_results (
  tournament_id TEXT NOT NULL REFERENCES tournaments(id),
  account_id TEXT NOT NULL,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  units INTEGER NOT NULL CHECK (units >= 0),
  games INTEGER NOT NULL CHECK (games >= 1),
  rank_sum INTEGER NOT NULL CHECK (rank_sum >= games),
  knockouts INTEGER CHECK (knockouts >= 0),
  firsts INTEGER NOT NULL CHECK (firsts >= 0),
  seconds INTEGER NOT NULL CHECK (seconds >= 0),
  thirds INTEGER NOT NULL CHECK (thirds >= 0),
  fourths INTEGER NOT NULL CHECK (fourths >= 0),
  PRIMARY KEY (tournament_id, account_id)
) STRICT;
CREATE INDEX tournament_results_account ON tournament_results (account_id, rank);

-- 旧版の成績も、退会しても残す。
CREATE TABLE legacy_tournament_results_new (
  tournament_id TEXT NOT NULL REFERENCES legacy_tournaments(id),
  account_id TEXT NOT NULL,
  rank INTEGER NOT NULL CHECK (rank >= 1),
  points_units INTEGER NOT NULL CHECK (points_units >= 0),
  games INTEGER NOT NULL CHECK (games >= 1),
  PRIMARY KEY (tournament_id, account_id)
) STRICT;
INSERT INTO legacy_tournament_results_new SELECT * FROM legacy_tournament_results;
DROP TABLE legacy_tournament_results;
ALTER TABLE legacy_tournament_results_new RENAME TO legacy_tournament_results;
CREATE INDEX legacy_tournament_results_account ON legacy_tournament_results (account_id, rank);
