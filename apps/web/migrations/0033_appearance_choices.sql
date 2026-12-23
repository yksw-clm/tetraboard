CREATE TABLE appearance_choices (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  family TEXT NOT NULL,
  choice TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, family)
) STRICT, WITHOUT ROWID;
