CREATE TABLE account_suspensions (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason TEXT NOT NULL,
  starts_at INTEGER NOT NULL,
  ends_at INTEGER,
  admin_id TEXT NOT NULL
) STRICT;

CREATE TABLE moderation_actions_new (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('resolve', 'dismiss', 'reset_room_name', 'reset_display_name', 'reset_avatar_image', 'set_image_switch', 'suspend', 'unsuspend')),
  target_kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  room_id TEXT,
  report_count INTEGER NOT NULL,
  memo TEXT,
  detail TEXT,
  created_at INTEGER NOT NULL
) STRICT;

INSERT INTO moderation_actions_new SELECT * FROM moderation_actions;
DROP TABLE moderation_actions;
ALTER TABLE moderation_actions_new RENAME TO moderation_actions;

CREATE INDEX moderation_actions_target ON moderation_actions (target_kind, target_id, created_at);
CREATE INDEX moderation_actions_created ON moderation_actions (created_at);
