CREATE TABLE tournaments (
  id TEXT PRIMARY KEY NOT NULL, -- 内部 ID
  number INTEGER NOT NULL CHECK (number >= 1), -- 旧版と共通の大会番号
  game_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('weekly', 'special')),
  starts_at INTEGER NOT NULL, -- UNIX ミリ秒
  ends_at INTEGER NOT NULL,
  settings TEXT NOT NULL CHECK (json_valid(settings)), -- 作るときの時計の決まり
  cancelled_at INTEGER,
  finalized_at INTEGER,
  created_at INTEGER NOT NULL,
  CHECK (ends_at > starts_at),
  CHECK (cancelled_at IS NULL OR finalized_at IS NULL)
) STRICT;

CREATE UNIQUE INDEX tournaments_number ON tournaments (number);
-- 毎週の回はゲームと開始の時刻で一意（ADR 0172 決定 2）。
CREATE UNIQUE INDEX tournaments_weekly ON tournaments (game_id, starts_at) WHERE kind = 'weekly';
-- 一覧、重なりの確認、定期処理で使う。
CREATE INDEX tournaments_starts_at ON tournaments (starts_at);
