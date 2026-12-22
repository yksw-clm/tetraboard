CREATE TABLE account_favorite_games (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, game_id)
) STRICT, WITHOUT ROWID;
