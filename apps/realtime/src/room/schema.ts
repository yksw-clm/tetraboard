const schemaVersionKey = "schema-version";

export const EVENTS_TABLE_SQL = `CREATE TABLE events (
    seq INTEGER PRIMARY KEY,
    event TEXT NOT NULL
  )`;

const migrations = [
  `CREATE TABLE room (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    game_id TEXT NOT NULL,
    rules_version INTEGER NOT NULL,
    settings TEXT NOT NULL,
    seat_count INTEGER NOT NULL,
    host_id TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE seats (
    seat INTEGER PRIMARY KEY,
    player_id TEXT NOT NULL UNIQUE,
    joined_at INTEGER NOT NULL
  );
  CREATE TABLE match_players (
    seat INTEGER PRIMARY KEY,
    player_id TEXT NOT NULL
  );
  CREATE TABLE events (
    seq INTEGER PRIMARY KEY,
    event TEXT NOT NULL
  );`,
  `ALTER TABLE room ADD COLUMN room_id TEXT;
  ALTER TABLE room ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
  UPDATE room SET updated_at = created_at;
  CREATE TABLE match (
    id TEXT PRIMARY KEY,
    started_at INTEGER NOT NULL,
    ended_at INTEGER,
    archived_at INTEGER,
    archive_retry_at INTEGER,
    archive_attempts INTEGER NOT NULL DEFAULT 0
  );
  INSERT INTO match (id, started_at)
    SELECT lower(hex(randomblob(16))), created_at FROM room
    WHERE EXISTS (SELECT 1 FROM match_players);`,
  `ALTER TABLE room ADD COLUMN cpu_move_delay_ms INTEGER NOT NULL DEFAULT 1000
    CHECK (cpu_move_delay_ms BETWEEN 0 AND 10000);
  ALTER TABLE seats RENAME TO old_seats;
  CREATE TABLE seats (
    seat INTEGER PRIMARY KEY,
    player_id TEXT UNIQUE,
    joined_at INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('human', 'cpu')),
    cpu_level TEXT,
    CHECK ((kind = 'human') = (player_id IS NOT NULL)),
    CHECK ((kind = 'cpu') = (cpu_level IS NOT NULL))
  );
  INSERT INTO seats (seat, player_id, joined_at, kind)
    SELECT seat, player_id, joined_at, 'human' FROM old_seats;
  DROP TABLE old_seats;
  ALTER TABLE match_players RENAME TO old_match_players;
  CREATE TABLE match_players (
    seat INTEGER PRIMARY KEY,
    player_id TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('human', 'cpu')),
    cpu_level TEXT,
    CHECK ((kind = 'human') = (player_id IS NOT NULL)),
    CHECK ((kind = 'cpu') = (cpu_level IS NOT NULL))
  );
  INSERT INTO match_players (seat, player_id, kind)
    SELECT seat, player_id, 'human' FROM old_match_players;
  DROP TABLE old_match_players;`,
  `ALTER TABLE room ADD COLUMN name TEXT NOT NULL DEFAULT 'ルーム';
  ALTER TABLE room ADD COLUMN index_listed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE room ADD COLUMN index_retry_at INTEGER;
  ALTER TABLE room ADD COLUMN index_attempts INTEGER NOT NULL DEFAULT 0;
  UPDATE room SET index_retry_at = created_at;`,
  `ALTER TABLE seats ADD COLUMN left_at INTEGER;
  ALTER TABLE room ADD COLUMN vacated_at INTEGER;
  ALTER TABLE room ADD COLUMN host_left INTEGER NOT NULL DEFAULT 0;`,
  `ALTER TABLE seats ADD COLUMN disconnected_at INTEGER;
  ALTER TABLE match_players ADD COLUMN dropped_at INTEGER;`,
  `CREATE TABLE chat_messages (
    seq INTEGER PRIMARY KEY,
    id TEXT NOT NULL UNIQUE,
    player_id TEXT NOT NULL,
    seat INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('text', 'stamp')),
    body TEXT NOT NULL,
    sent_at INTEGER NOT NULL
  );
  CREATE INDEX chat_messages_player ON chat_messages (player_id, sent_at);`,
  `ALTER TABLE seats ADD COLUMN ready_at INTEGER;
  ALTER TABLE room ADD COLUMN starts_at INTEGER;`,
  `CREATE TABLE rated (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    deadline_at INTEGER NOT NULL,
    started_at INTEGER,
    aborted_at INTEGER,
    abort_reason TEXT CHECK (abort_reason IN ('deadline', 'left', 'paused')),
    returnees TEXT,
    release_retry_at INTEGER,
    release_attempts INTEGER NOT NULL DEFAULT 0,
    released_at INTEGER,
    exclusion TEXT,
    result TEXT
  );
  CREATE TABLE rated_seats (
    seat INTEGER PRIMARY KEY,
    account_id TEXT,
    rating REAL NOT NULL,
    sigma REAL,
    games INTEGER
  );`,
  `CREATE TABLE IF NOT EXISTS tournament (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    tournament_id TEXT NOT NULL,
    ends_at INTEGER NOT NULL,
    cpu_level TEXT NOT NULL,
    replaced TEXT NOT NULL DEFAULT '[]',
    original_seats TEXT NOT NULL,
    deadline_at INTEGER NOT NULL,
    started_at INTEGER,
    aborted_at INTEGER,
    abort_reason TEXT CHECK (abort_reason IN ('nobody', 'left', 'ended', 'paused')),
    returnees TEXT,
    release_retry_at INTEGER,
    release_attempts INTEGER NOT NULL DEFAULT 0,
    released_at INTEGER
  );`,
  "ALTER TABLE tournament ADD COLUMN points TEXT",
  "ALTER TABLE rated_seats ADD COLUMN record TEXT;",
  "ALTER TABLE chat_messages ADD COLUMN hidden_at INTEGER;",
];

export function hasRoomSchema(storage: DurableObjectStorage): boolean {
  return storage.kv.get<number>(schemaVersionKey) !== undefined;
}

/** 足りない移行を順に当て、表の変更と版の更新をまとめて保存する。 */
export function migrate(storage: DurableObjectStorage): void {
  const version = storage.kv.get<number>(schemaVersionKey) ?? 0;
  for (const [index, sql] of migrations.entries()) {
    if (index < version) continue;
    storage.transactionSync(() => {
      storage.sql.exec(sql);
      storage.kv.put(schemaVersionKey, index + 1);
    });
  }
}
