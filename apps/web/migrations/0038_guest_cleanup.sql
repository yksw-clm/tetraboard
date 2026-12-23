-- ゲストの片付けは、スイッチの行を入れるまで動かさない（ADR 0157）。
CREATE TABLE guest_cleanup (
  id INTEGER PRIMARY KEY NOT NULL CHECK (id = 1),
  state TEXT NOT NULL CHECK (state IN ('on', 'off')),
  since INTEGER NOT NULL,
  cursor TEXT NOT NULL DEFAULT '',
  updated_at INTEGER NOT NULL
) STRICT;
