-- ブラウザ通知の購読は端末ごとに保存する。
CREATE TABLE push_subscriptions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  four_shogi INTEGER NOT NULL CHECK (four_shogi IN (0, 1)),
  four_reversi INTEGER NOT NULL CHECK (four_reversi IN (0, 1)),
  created_at INTEGER NOT NULL,
  seen_at INTEGER NOT NULL,
  fail_count INTEGER NOT NULL DEFAULT 0,
  rejected_count INTEGER NOT NULL DEFAULT 0,
  CHECK (four_shogi = 1 OR four_reversi = 1)
) STRICT;
CREATE INDEX push_subscriptions_seen_at ON push_subscriptions (seen_at);

CREATE INDEX push_subscriptions_owner ON push_subscriptions (owner_id, seen_at DESC, id DESC);

-- 大会ごとに送った位置を記録する。
CREATE TABLE tournament_pushes (
  tournament_id TEXT PRIMARY KEY NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  last_subscription_id INTEGER NOT NULL DEFAULT 0,
  finished_at INTEGER
) STRICT;
