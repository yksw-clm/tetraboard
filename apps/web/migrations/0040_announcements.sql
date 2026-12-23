-- 運営が書くお知らせと、ロビーに載せる期限を持つ（ADR 0174）。
CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  kind TEXT NOT NULL,
  date TEXT NOT NULL,
  published INTEGER NOT NULL CHECK (published IN (0, 1)),
  lobby_until INTEGER,
  first_published_at INTEGER,
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  -- 公開中の記事は、初めて公開した時刻を必ず持つ（ベルが使う）。
  CHECK (published = 0 OR first_published_at IS NOT NULL)
) STRICT;

CREATE INDEX announcements_published_order
  ON announcements (published, date DESC, created_at DESC, id DESC);

-- ロビーは期限内の記事だけを読む。期限は保存の日から 90 日までなので、読む行は頭打ちになる。
CREATE INDEX announcements_lobby
  ON announcements (lobby_until) WHERE published = 1 AND lobby_until IS NOT NULL;
