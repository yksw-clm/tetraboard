CREATE TABLE handle_history (
  handle TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL,
  claimed_at INTEGER NOT NULL
) STRICT;

INSERT INTO handle_history (handle, account_id, claimed_at)
SELECT handle, account_id, updated_at FROM profiles WHERE handle IS NOT NULL;

CREATE TRIGGER profiles_check_handle_insert
BEFORE INSERT ON profiles
WHEN NEW.handle IS NOT NULL AND EXISTS (
  SELECT 1 FROM handle_history WHERE handle = NEW.handle AND account_id <> NEW.account_id
)
BEGIN
  SELECT RAISE(ABORT, 'handle_taken');
END;

-- 外側の UPSERT の DO UPDATE は OR IGNORE を上書きするため、衝突時の処理も明示する。
CREATE TRIGGER profiles_record_handle_insert
AFTER INSERT ON profiles
WHEN NEW.handle IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO handle_history (handle, account_id, claimed_at)
  VALUES (NEW.handle, NEW.account_id, NEW.updated_at)
  ON CONFLICT(handle) DO NOTHING;
END;

CREATE TRIGGER profiles_check_handle_update
BEFORE UPDATE OF handle ON profiles
WHEN NEW.handle IS NOT NULL AND EXISTS (
  SELECT 1 FROM handle_history WHERE handle = NEW.handle AND account_id <> NEW.account_id
)
BEGIN
  SELECT RAISE(ABORT, 'handle_taken');
END;

CREATE TRIGGER profiles_record_handle_update
AFTER UPDATE OF handle ON profiles
WHEN NEW.handle IS NOT NULL
BEGIN
  INSERT OR IGNORE INTO handle_history (handle, account_id, claimed_at)
  VALUES (NEW.handle, NEW.account_id, NEW.updated_at)
  ON CONFLICT(handle) DO NOTHING;
END;
