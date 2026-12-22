import process from "node:process";
import { checkLegacyColumns, legacyQuery } from "./export.ts";
import type { Environment } from "./export.ts";
import { integer, json, stringField } from "./jsonl.ts";
import { publishFile } from "./paths.ts";

const pendingChecks = [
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

export async function precheck(
  work: string,
  fetcher = fetch,
  env: Environment = process.env,
  print: (line: string) => void = console.log,
): Promise<number> {
  const query = legacyQuery(env, fetcher, "precheck");
  await checkLegacyColumns(query, [
    { table: "room_index", columns: ["closed", "human_count", "status"] },
    ...pendingChecks.map(([table, , columns]) => ({ table, columns })),
    { table: "user", columns: ["id", "username", "createdAt", "updatedAt", "publicProfileId"] },
    { table: "account", columns: ["userId"] },
  ]);

  async function count(sql: string): Promise<number> {
    const [row] = await query(sql);
    return integer(row?.n, { file: "precheck", line: 1 }, "件数");
  }

  const rooms = await query(
    "SELECT status, COUNT(*) AS n FROM room_index WHERE closed = 0 AND human_count > 0 GROUP BY status ORDER BY status",
  );
  const room_index = Object.fromEntries(
    rooms.map((row, index) => {
      const location = { file: "room_index", line: index + 1 };
      return [stringField({ ...location, row }, "status"), integer(row.n, location, "件数")];
    }),
  );
  const pending: Record<string, number> = {};
  for (const [table, where] of pendingChecks) {
    pending[table] = await count(`SELECT COUNT(*) AS n FROM ${table}${where}`);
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
  publishFile(work, "reports", "precheck.json", json({ room_index, ...pending, profiles }), true);

  const waiting = Object.keys(pending).filter((key) => pending[key] !== 0);
  if (Object.values(room_index).some((n) => n !== 0)) waiting.unshift("room_index");
  const profileIssues = Object.entries(profiles)
    .filter(([, n]) => n !== 0)
    .map(([key]) => key);
  print(waiting.length ? `待つ（${waiting.join("、")}）` : "待たずに進める");
  if (profileIssues.length) print(`変換で止まるか除かれる見込み（${profileIssues.join("、")}）`);
  return waiting.length || profileIssues.length ? 1 : 0;
}
