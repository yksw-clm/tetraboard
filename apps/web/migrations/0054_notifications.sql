-- ADR 0190 決定 3
CREATE TABLE notification_state (
  account_id TEXT PRIMARY KEY NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  seen_at INTEGER NOT NULL,
  announcements INTEGER NOT NULL DEFAULT 1 CHECK (announcements IN (0, 1)),
  tournaments INTEGER NOT NULL DEFAULT 1 CHECK (tournaments IN (0, 1)),
  replies INTEGER NOT NULL DEFAULT 1 CHECK (replies IN (0, 1))
) STRICT;

CREATE TABLE notifications (
  id INTEGER PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tournament', 'reply')),
  created_at INTEGER NOT NULL,
  tournament_id TEXT,
  rank INTEGER,
  tied INTEGER CHECK (tied IN (0, 1)),
  units INTEGER,
  games INTEGER,
  entrants INTEGER,
  topic_id INTEGER,
  from_seq INTEGER,
  CHECK (
    (kind = 'tournament' AND tournament_id IS NOT NULL AND rank IS NOT NULL
      AND tied IS NOT NULL AND units IS NOT NULL AND games IS NOT NULL AND entrants IS NOT NULL
      AND topic_id IS NULL AND from_seq IS NULL)
    OR (kind = 'reply' AND topic_id IS NOT NULL AND from_seq IS NOT NULL
      AND tournament_id IS NULL AND rank IS NULL AND tied IS NULL
      AND units IS NULL AND games IS NULL AND entrants IS NULL)
  )
) STRICT;

CREATE UNIQUE INDEX notifications_tournament ON notifications (account_id, tournament_id)
  WHERE kind = 'tournament';
CREATE UNIQUE INDEX notifications_reply ON notifications (account_id, topic_id)
  WHERE kind = 'reply';
CREATE INDEX notifications_account_created ON notifications (account_id, created_at DESC);
CREATE INDEX notifications_created ON notifications (created_at);
CREATE INDEX notifications_reply_topic ON notifications (topic_id) WHERE kind = 'reply';
CREATE INDEX announcements_bell ON announcements (first_published_at DESC) WHERE published = 1;
