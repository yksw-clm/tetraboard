CREATE TABLE cover_images (
  id TEXT PRIMARY KEY,
  -- 退会のあとも、R2 から消すまで行を残す。
  account_id TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('webp', 'jpeg')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'retired')),
  created_at INTEGER NOT NULL,
  retired_at INTEGER
) STRICT;

CREATE INDEX cover_images_account ON cover_images (account_id, created_at);
CREATE INDEX cover_images_state ON cover_images (state, retired_at);

ALTER TABLE profiles ADD COLUMN cover_image TEXT;
ALTER TABLE reports ADD COLUMN cover_image TEXT;

CREATE INDEX reports_cover_image ON reports (cover_image, status, created_at) WHERE cover_image IS NOT NULL;
