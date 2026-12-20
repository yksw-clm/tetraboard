CREATE TABLE ratings (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  rating REAL NOT NULL,
  sigma REAL,
  games INTEGER NOT NULL CHECK (games >= 0),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
) STRICT;

CREATE INDEX ratings_game_rating ON ratings (game_id, rating);

-- match_id と account_id は外部キーにしない（ADR 0028 の決定 8、0043 の決定 9）。
CREATE TABLE rating_changes (
  match_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  games INTEGER NOT NULL,
  rating_before REAL NOT NULL,
  rating_after REAL NOT NULL,
  sigma_before REAL,
  sigma_after REAL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (match_id, account_id),
  UNIQUE (account_id, game_id, games)
) STRICT;

CREATE TABLE rated_entries (
  account_id TEXT NOT NULL,
  game_id TEXT NOT NULL,
  room_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
) STRICT;

CREATE INDEX rated_entries_room ON rated_entries (room_id);

ALTER TABLE matches ADD COLUMN rated INTEGER NOT NULL DEFAULT 0 CHECK (rated IN (0, 1));
ALTER TABLE matches ADD COLUMN rating_exclusion TEXT;
