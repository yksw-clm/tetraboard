-- 大会の局の、人間の席ごとの点（ADR 0172 決定 4・9）。CPU の行は作らない。
-- account_id は accounts への外部キーにしない。退会しても残す（ADR 0172 決定 10）。
CREATE TABLE tournament_points (
  match_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  tournament_id TEXT NOT NULL,
  rank INTEGER NOT NULL CHECK (rank BETWEEN 1 AND 4),
  units INTEGER NOT NULL CHECK (units >= 0), -- 12 単位で 1 点
  knockouts INTEGER CHECK (knockouts >= 0), -- 四人将棋だけ。ほかは NULL
  PRIMARY KEY (match_id, account_id)
) STRICT;
CREATE INDEX tournament_points_by_tournament ON tournament_points (tournament_id, account_id);
-- 参加の回数とゲストの片付けに使う。
CREATE INDEX tournament_points_by_account ON tournament_points (account_id, tournament_id);

-- 大会の詳細に進行中の局を出す（ADR 0179 決定 6）。
ALTER TABLE open_rooms ADD COLUMN tournament_id TEXT;
CREATE INDEX open_rooms_by_tournament ON open_rooms (tournament_id, status) WHERE tournament_id IS NOT NULL;
