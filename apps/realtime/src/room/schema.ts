const schemaVersionKey = "schema-version";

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
