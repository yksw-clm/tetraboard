CREATE TABLE feedback (
  id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT NOT NULL,
  page TEXT,
  user_agent TEXT,
  viewport TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'checked')),
  checked_by TEXT,
  checked_at INTEGER,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX feedback_account_created ON feedback (account_id, created_at);
CREATE INDEX feedback_status_created ON feedback (status, created_at);
