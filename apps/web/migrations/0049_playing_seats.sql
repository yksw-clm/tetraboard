CREATE TABLE playing_seats (
  account_id TEXT PRIMARY KEY NOT NULL,
  room_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  created_at INTEGER NOT NULL
) STRICT;

CREATE INDEX playing_seats_room ON playing_seats (room_id);
