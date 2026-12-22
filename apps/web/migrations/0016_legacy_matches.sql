ALTER TABLE matches ADD COLUMN origin TEXT NOT NULL DEFAULT 'room'
  CHECK (origin IN ('room', 'legacy'));

CREATE TABLE legacy_record_accounts (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL
) STRICT;
