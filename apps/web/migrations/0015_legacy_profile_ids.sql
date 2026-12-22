-- 旧版の公開プロフィール ID から内部 ID を引く。統合元のゲストも残す。
CREATE TABLE legacy_profile_ids (
  public_profile_id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL
) STRICT;
