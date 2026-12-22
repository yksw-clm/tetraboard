CREATE TABLE avatar_images (
  id TEXT PRIMARY KEY,
  -- 退会のあとも、R2 から消すまで行を残す。
  account_id TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('webp', 'png')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'retired')),
  created_at INTEGER NOT NULL,
  retired_at INTEGER
) STRICT;

CREATE INDEX avatar_images_account ON avatar_images (account_id, created_at);
CREATE INDEX avatar_images_state ON avatar_images (state, retired_at);

ALTER TABLE profiles ADD COLUMN avatar_image TEXT;
