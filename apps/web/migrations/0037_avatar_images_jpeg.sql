CREATE TABLE avatar_images_new (
  id TEXT PRIMARY KEY,
  -- 退会のあとも、R2 から消すまで行を残す。
  account_id TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('webp', 'png', 'jpeg')),
  state TEXT NOT NULL CHECK (state IN ('pending', 'active', 'retired')),
  created_at INTEGER NOT NULL,
  retired_at INTEGER,
  origin TEXT NOT NULL DEFAULT 'upload' CHECK (origin IN ('upload', 'legacy'))
) STRICT;

INSERT INTO avatar_images_new (id, account_id, format, state, created_at, retired_at, origin)
SELECT id, account_id, format, state, created_at, retired_at, origin FROM avatar_images;
DROP TABLE avatar_images;
ALTER TABLE avatar_images_new RENAME TO avatar_images;

CREATE INDEX avatar_images_account ON avatar_images (account_id, created_at);
CREATE INDEX avatar_images_state ON avatar_images (state, retired_at);
