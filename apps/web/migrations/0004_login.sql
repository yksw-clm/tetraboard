CREATE TABLE account_identities (
  provider TEXT NOT NULL CHECK (provider IN ('google', 'discord', 'x')),
  subject TEXT NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (provider, subject),
  UNIQUE (account_id, provider)
) STRICT;

CREATE TABLE account_merges (
  source_account_id TEXT PRIMARY KEY NOT NULL,
  target_account_id TEXT NOT NULL REFERENCES accounts(id),
  merged_at INTEGER NOT NULL
) STRICT;

CREATE INDEX account_merges_target_account_id ON account_merges(target_account_id);

ALTER TABLE sessions ADD COLUMN max_age_ms INTEGER NOT NULL DEFAULT 15552000000;
