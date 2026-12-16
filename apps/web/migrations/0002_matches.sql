CREATE TABLE matches (
  id TEXT PRIMARY KEY NOT NULL,
  room_id TEXT,
  game_id TEXT NOT NULL,
  rules_version INTEGER NOT NULL,
  settings TEXT NOT NULL,
  seat_count INTEGER NOT NULL,
  started_at INTEGER NOT NULL,
  ended_at INTEGER NOT NULL,
  outcome_detail TEXT NOT NULL
) STRICT;

CREATE TABLE match_players (
  match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('human', 'cpu')),
  account_id TEXT,
  rank INTEGER NOT NULL,
  team INTEGER,
  PRIMARY KEY (match_id, seat),
  CHECK ((kind = 'human') = (account_id IS NOT NULL))
) STRICT;

CREATE TABLE match_events (
  match_id TEXT PRIMARY KEY NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  events TEXT NOT NULL
) STRICT;
