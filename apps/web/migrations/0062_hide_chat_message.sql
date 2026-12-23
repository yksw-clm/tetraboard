CREATE TABLE moderation_actions_new (
  id TEXT PRIMARY KEY NOT NULL,
  admin_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('resolve', 'dismiss', 'reset_room_name', 'reset_display_name', 'reset_avatar_image', 'reset_cover_image', 'set_image_switch', 'suspend', 'unsuspend', 'create_tournament', 'cancel_tournament', 'delete_board_post', 'board_ban', 'board_unban', 'set_board_switch', 'hide_chat_message', 'unhide_chat_message', 'reset_profile_message')),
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
