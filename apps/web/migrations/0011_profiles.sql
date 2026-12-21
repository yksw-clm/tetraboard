CREATE TABLE profiles (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  display_name TEXT,
  handle TEXT,
  avatar_preset TEXT,
  updated_at INTEGER NOT NULL
) STRICT;

CREATE UNIQUE INDEX profiles_handle ON profiles (handle) WHERE handle IS NOT NULL;

CREATE TABLE moderation_actions_new (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('resolve', 'dismiss', 'reset_room_name', 'reset_display_name')),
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
