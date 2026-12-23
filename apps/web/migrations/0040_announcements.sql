-- 運営が書くお知らせと、ロビーに載せる期限を持つ。
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL,
  date TEXT NOT NULL,
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  lobby_until INTEGER,
  first_published_at INTEGER,
  version INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL
) STRICT;

CREATE INDEX announcements_published_order
  ON announcements (published, date DESC, created_at DESC, id DESC);
