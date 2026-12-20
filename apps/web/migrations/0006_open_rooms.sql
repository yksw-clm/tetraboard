CREATE TABLE open_rooms (
  room_id TEXT PRIMARY KEY NOT NULL,
  game_id TEXT NOT NULL,
  name TEXT NOT NULL,
  settings TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'playing')),
  seats TEXT NOT NULL,
  host_id TEXT NOT NULL,
  open_seats INTEGER NOT NULL,
  listed INTEGER NOT NULL CHECK (listed IN (0, 1)),
  updated_at INTEGER NOT NULL
);

CREATE INDEX open_rooms_by_game ON open_rooms (game_id, listed, status, updated_at);
CREATE INDEX open_rooms_for_lobby ON open_rooms (listed, status, open_seats, updated_at);

CREATE TABLE open_room_seats (
  room_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  PRIMARY KEY (room_id, account_id)
);

CREATE INDEX open_room_seats_by_account ON open_room_seats (account_id);
