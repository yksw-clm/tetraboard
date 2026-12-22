import process from "node:process";
import { checkLegacyColumns, legacyQuery } from "./export.ts";
import type { Environment } from "./export.ts";
import { integer, json, stringField } from "./jsonl.ts";
import { publishFile } from "./paths.ts";

const pendingChecks = [
  ["room_index", " WHERE closed = 0 AND status = 'playing'", ["closed", "status"]],
  ["account_room_seats", "", []],
  ["match_participant_accounts", " WHERE state = 'pending'", ["state"]],
  ["elo_rating_pending", "", []],
  ["skill_rating_pending", "", []],
  ["deleted_accounts", " WHERE completed_at_ms IS NULL", ["completed_at_ms"]],
] as const;

// trim の対象は JavaScript の空白文字に合わせる。小文字への変換は SQLite の範囲で行う。
const whitespace =
  "char(9, 10, 11, 12, 13, 32, 160, 5760, 8192, 8193, 8194, 8195, 8196, 8197, 8198, 8199, 8200, 8201, 8202, 8232, 8233, 8239, 8287, 12288, 65279)";
const trimmed = `trim(username, ${whitespace})`;
const hex = "[0-9A-Fa-f]";
const uuid = [8, 4, 4, 4, 12].map((length) => hex.repeat(length)).join("-");
const digit = "[0-9]";
const isoPrefix = `${digit.repeat(4)}-${digit.repeat(2)}-${digit.repeat(2)}T*`;

function invalidTime(column: "createdAt" | "updatedAt"): string {
  return `CASE typeof(${column})
    WHEN 'integer' THEN ${column} < 100000000000 OR ${column} >= 100000000000000
    WHEN 'text' THEN ${column} NOT GLOB '${isoPrefix}'
    ELSE 1 END`;
}

function eligibleEntry(alias: "e" | "target"): string {
  return `${alias}.deleted = 0 AND ${alias}.account_id IS NOT NULL
          AND EXISTS (SELECT 1 FROM "user" AS u WHERE u.id = ${alias}.account_id)
          AND EXISTS (
            SELECT 1 FROM tournament_scores AS s
            WHERE s.entry_id = ${alias}.id AND s.tournament_key = ${alias}.tournament_key
              AND s.games >= 1 AND s.final_rank IS NOT NULL
          )`;
}

export async function precheck(
  work: string,
  fetcher = fetch,
  env: Environment = process.env,
  print: (line: string) => void = console.log,
): Promise<number> {
  const query = legacyQuery(env, fetcher, "precheck");
  await checkLegacyColumns(query, [
    ...pendingChecks.map(([table, , columns]) => ({ table, columns })),
    { table: "user", columns: ["id", "username", "createdAt", "updatedAt", "publicProfileId"] },
    { table: "account", columns: ["userId"] },
    { table: "tournaments", columns: ["key", "game", "finalized_at_ms"] },
    { table: "tournament_entries", columns: ["id", "tournament_key", "account_id", "deleted"] },
    { table: "tournament_scores", columns: ["entry_id", "tournament_key", "games", "final_rank"] },
    { table: "guest_account_merges", columns: ["guest_id", "account_id"] },
    { table: "matches", columns: ["record_json"] },
    { table: "match_event_chunks", columns: ["events_json"] },
  ]);

  async function count(sql: string): Promise<number> {
    const [row] = await query(sql);
    return integer(row?.n, { file: "precheck", line: 1 }, "件数");
  }

  const rooms = await query(
    "SELECT status, COUNT(*) AS n FROM room_index WHERE closed = 0 AND status <> 'playing' GROUP BY status ORDER BY status",
  );
  const room_index = Object.fromEntries(
    rooms.map((row, index) => {
      const location = { file: "room_index", line: index + 1 };
      return [stringField({ ...location, row }, "status"), integer(row.n, location, "件数")];
    }),
  );
  const wait: Record<string, number> = {};
  for (const [table, where] of pendingChecks) {
    wait[table] = await count(`SELECT COUNT(*) AS n FROM ${table}${where}`);
  }
  const profiles = {
    duplicate_handle: await count(
      `
      SELECT COUNT(*) AS n FROM (
        SELECT lower(CASE WHEN substr(${trimmed}, 1, 1) = '@'
          THEN substr(${trimmed}, 2) ELSE ${trimmed} END) AS handle
        FROM "user" WHERE ${trimmed} <> ''
        GROUP BY handle HAVING COUNT(*) > 1
      )`.trim(),
    ),
    invalid_created_at: await count(
      `SELECT COUNT(*) AS n FROM "user" WHERE ${invalidTime("createdAt")}`,
    ),
    invalid_updated_at: await count(
      `SELECT COUNT(*) AS n FROM "user" WHERE ${invalidTime("updatedAt")}`,
    ),
    invalid_public_profile_id: await count(
      `
      SELECT COUNT(*) AS n FROM "user" WHERE publicProfileId IS NOT NULL AND
        (typeof(publicProfileId) <> 'text' OR length(CAST(publicProfileId AS BLOB)) <> 36
          OR publicProfileId NOT GLOB '${uuid}')
    `.trim(),
    ),
    guest_handle: await count(
      `
      SELECT COUNT(*) AS n FROM "user" AS u WHERE u.username <> '' AND
        NOT EXISTS (SELECT 1 FROM account AS a WHERE a.userId = u.id)
    `.trim(),
    ),
  };
  const finalizedEntries = `FROM tournament_entries AS e
    JOIN tournaments AS t ON t.key = e.tournament_key
    WHERE t.finalized_at_ms IS NOT NULL`;
  const tournaments = {
    tournament_merged_collision: await count(
      `SELECT COUNT(*) AS n ${finalizedEntries}
      AND ${eligibleEntry("e")}
      AND EXISTS (
        SELECT 1 FROM guest_account_merges AS m
        JOIN tournament_entries AS target
          ON target.tournament_key = e.tournament_key AND target.account_id = m.account_id
        WHERE m.guest_id = e.account_id AND target.account_id <> e.account_id
          AND ${eligibleEntry("target")}
          AND NOT EXISTS (
            SELECT 1 FROM guest_account_merges AS next WHERE next.guest_id = target.account_id
          )
      )`,
    ),
    tournament_unknown_account: await count(
      `SELECT COUNT(*) AS n ${finalizedEntries}
      AND e.account_id IS NOT NULL AND e.deleted = 0
      AND NOT EXISTS (SELECT 1 FROM "user" AS u WHERE u.id = e.account_id)`,
    ),
    tournament_unknown_game: await count(
      `SELECT COUNT(*) AS n FROM tournaments WHERE finalized_at_ms IS NOT NULL
      AND (game IS NULL OR game NOT IN ('four-shogi', 'four-reversi', 'four-gomoku'))`,
    ),
  };
  const size = {
    matches_record_json: await count(
      "SELECT COALESCE(MAX(length(CAST(record_json AS BLOB))), 0) AS n FROM matches",
    ),
    match_event_chunks_events_json: await count(
      "SELECT COALESCE(MAX(length(CAST(events_json AS BLOB))), 0) AS n FROM match_event_chunks",
    ),
  };
  const review = { room_index, profiles, tournaments, size };
  publishFile(work, "reports", "precheck.json", json({ wait, review }), true);

  const waiting = Object.keys(wait).filter((key) => wait[key] !== 0);
  const reviewItems = Object.entries({ ...profiles, ...tournaments })
    .filter(([, n]) => n !== 0)
    .map(([key]) => key);
  if (Object.values(room_index).some((n) => n !== 0)) reviewItems.unshift("room_index");
  print(waiting.length ? `待つ（${waiting.join("、")}）` : "待たずに進める");
  if (reviewItems.length)
    print(`リハーサルで確かめる（変換で止まるか除かれる見込み）: ${reviewItems.join("、")}`);
  return waiting.length ? 1 : 0;
}
