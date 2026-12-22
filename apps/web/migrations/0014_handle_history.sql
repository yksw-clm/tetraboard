CREATE TABLE handle_history (
  handle TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL
) STRICT;

INSERT INTO handle_history (handle, account_id, claimed_at)
SELECT handle, account_id, updated_at FROM profiles WHERE handle IS NOT NULL;
