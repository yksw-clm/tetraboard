CREATE TABLE image_switch (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  state TEXT NOT NULL CHECK (state IN ('open', 'paused', 'hidden')),
  updated_by TEXT NOT NULL,
  updated_at INTEGER NOT NULL
) STRICT;

ALTER TABLE reports ADD COLUMN avatar_image TEXT;
CREATE INDEX reports_avatar_image ON reports (avatar_image, status, created_at) WHERE avatar_image IS NOT NULL;
-- 画像のない既存の通報にも画像用の空欄を足す。移し替えの間は一時的な接頭辞で区別する。
UPDATE reports SET dedup_key = ':' || dedup_key || ':' WHERE target_kind = 'account';
UPDATE reports SET dedup_key = substr(dedup_key, 2) WHERE target_kind = 'account';

CREATE TABLE moderation_actions_new (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('resolve', 'dismiss', 'reset_room_name', 'reset_display_name', 'reset_avatar_image', 'set_image_switch')),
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
