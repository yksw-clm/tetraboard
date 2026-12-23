-- ADR 0175 決定 3
CREATE TABLE board_topics (
  id INTEGER PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('tournament', 'free', 'match')),
  game_id TEXT,
  title TEXT,
  author_account_id TEXT,
  request_id TEXT,
  match_public_id TEXT,
  match_step INTEGER CHECK (match_step BETWEEN 0 AND 10000),
  tournament_id TEXT,
  created_at INTEGER NOT NULL,
  listed_at INTEGER NOT NULL,
  sort_at INTEGER NOT NULL,
  live_posts INTEGER NOT NULL CHECK (live_posts >= 0),
  empty_until INTEGER,
  deleted_at INTEGER,
  UNIQUE (author_account_id, request_id),
  CHECK ((kind = 'match') = (match_public_id IS NOT NULL)),
  CHECK ((kind = 'match') = (match_step IS NOT NULL)),
  CHECK ((kind = 'tournament') = (tournament_id IS NOT NULL)),
  CHECK ((kind = 'tournament') = (empty_until IS NOT NULL)),
  CHECK ((kind = 'tournament') = (author_account_id IS NULL)),
  CHECK ((kind = 'tournament') = (request_id IS NULL)),
  CHECK ((kind = 'tournament' OR deleted_at IS NOT NULL) = (title IS NULL)),
  CHECK (kind <> 'tournament' OR deleted_at IS NULL),
  CHECK (kind = 'free' OR game_id IS NOT NULL)
) STRICT;

CREATE INDEX board_topics_sort ON board_topics (sort_at DESC, id DESC)
  WHERE live_posts > 0 OR kind = 'tournament';
CREATE INDEX board_topics_game_sort ON board_topics (game_id, sort_at DESC, id DESC)
  WHERE live_posts > 0 OR kind = 'tournament';
CREATE UNIQUE INDEX board_topics_match ON board_topics (match_public_id)
  WHERE kind = 'match' AND deleted_at IS NULL;
CREATE UNIQUE INDEX board_topics_tournament ON board_topics (tournament_id)
  WHERE tournament_id IS NOT NULL;
CREATE INDEX board_topics_author_created ON board_topics (author_account_id, created_at);

CREATE TABLE board_posts (
  id TEXT PRIMARY KEY,
  topic_id INTEGER NOT NULL REFERENCES board_topics (id),
  seq INTEGER NOT NULL CHECK (seq >= 1),
  author_account_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER,
  deleted_by TEXT CHECK (deleted_by IN ('author', 'admin', 'account_deleted')),
  UNIQUE (topic_id, seq),
  UNIQUE (author_account_id, request_id),
  CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
  CHECK ((deleted_at IS NULL) = (body <> ''))
) STRICT;

CREATE INDEX board_posts_author_created ON board_posts (author_account_id, created_at);
