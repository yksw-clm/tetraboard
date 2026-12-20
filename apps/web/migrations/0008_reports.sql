CREATE TABLE reports (
  id TEXT PRIMARY KEY NOT NULL,
  reporter_id TEXT NOT NULL,
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_account_id TEXT,
  room_id TEXT,
  game_id TEXT,
  snapshot TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  dedup_key TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE (reporter_id, dedup_key)
) STRICT;

CREATE INDEX reports_reporter_created ON reports (reporter_id, created_at);
CREATE INDEX reports_status_target ON reports (status, target_kind, target_id);
CREATE INDEX reports_target_account ON reports (target_account_id, created_at);
