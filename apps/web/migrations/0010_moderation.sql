CREATE TABLE moderation_actions (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('resolve', 'dismiss', 'reset_room_name')),
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  room_id TEXT,
  report_count INTEGER NOT NULL,
  memo TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX moderation_actions_target ON moderation_actions (target_kind, target_id, created_at);
CREATE INDEX moderation_actions_created ON moderation_actions (created_at);

ALTER TABLE reports ADD COLUMN action_id TEXT;
ALTER TABLE reports ADD COLUMN handled_at INTEGER;
CREATE INDEX reports_created ON reports (created_at);
