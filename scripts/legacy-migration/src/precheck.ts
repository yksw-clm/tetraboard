import { createHash } from "node:crypto";
import { lstatSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { MigrationError } from "./errors.ts";
import { checkLegacyColumns, LegacyQueryError, legacyQuery } from "./export.ts";
import type { Environment } from "./export.ts";
import { integer, json, object, stringField } from "./jsonl.ts";
import type { Row } from "./jsonl.ts";
import { publishFile, stagePath } from "./paths.ts";

const progressFile = "precheck-progress.json";
class StepError extends MigrationError {}
const errorFile = "precheck-error.json";

type Progress = Record<string, { key: string; rows: Row[] }>;

function readProgress(work: string): Progress {
  const path = join(stagePath(work, "reports"), progressFile);
  if (!lstatSync(path, { throwIfNoEntry: false })) return {};
  const value: unknown = JSON.parse(readFileSync(path, "utf8"));
  return object(value) && object(value.steps) ? (value.steps as Progress) : {};
}

// 文ごとに 1 要求で流す。通った文の結果は控えに書き、同じ作業ディレクトリで流し直すときは送らない。
// 失敗したら、何番目のどの文かと、伏せて切った誤りの文面を reports/ にだけ書き、端末には番号と誤り番号だけを出す。
function steps(work: string, query: ReturnType<typeof legacyQuery>) {
  const progress = readProgress(work);
  let index = 0;
  return async (name: string, sql: string, params: (string | number)[] = []): Promise<Row[]> => {
    index++;
    const key = createHash("sha256")
      .update(JSON.stringify([sql, params]))
      .digest("hex");
    const done = progress[name];
    if (done?.key === key) return done.rows;
    let rows: Row[];
    try {
      rows = await query(sql, params);
    } catch (error) {
      if (!(error instanceof LegacyQueryError)) throw error;
      publishFile(
        work,
        "reports",
        errorFile,
        json({ step: index, name, codes: error.codes, detail: error.detail }),
        true,
      );
      throw new StepError(`precheck:${index}: ${error.message}`);
    }
    progress[name] = { key, rows };
    publishFile(work, "reports", progressFile, json({ format: 1, steps: progress }), true);
    return rows;
  };
}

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
// D1 は LIKE と GLOB の型を 50 バイトまでしか受け付けない。UUID の形は、区切りの位置と、区切りを除いた
// 32 字が十六進だけであることを、短い型と substr で見る。
export const invalidPublicProfileId = `publicProfileId IS NOT NULL AND
        (typeof(publicProfileId) <> 'text' OR length(CAST(publicProfileId AS BLOB)) <> 36
          OR substr(publicProfileId, 9, 1) <> '-' OR substr(publicProfileId, 14, 1) <> '-'
          OR substr(publicProfileId, 19, 1) <> '-' OR substr(publicProfileId, 24, 1) <> '-'
          OR length(replace(publicProfileId, '-', '')) <> 32
          OR replace(publicProfileId, '-', '') GLOB '*[^0-9A-Fa-f]*')`;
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
  const step = steps(work, legacyQuery(env, fetcher, "precheck"));
  try {
    return await run(work, step, print);
  } catch (error) {
    // D1 の失敗のときだけ控えを残す。列の不足のような検査の違反では、表を直してから初めから流す。
    if (!(error instanceof StepError))
      rmSync(join(stagePath(work, "reports"), progressFile), { force: true });
    throw error;
  }
}

async function run(
  work: string,
  step: ReturnType<typeof steps>,
  print: (line: string) => void,
): Promise<number> {
  const query = (sql: string, params: (string | number)[] = []) =>
    step(params.length ? `columns:${String(params[0])}` : sql, sql, params);
  await checkLegacyColumns(query, [
    ...pendingChecks.map(([table, , columns]) => ({ table, columns })),
    {
      table: "user",
      columns: [
        "id",
        "username",
        "createdAt",
        "updatedAt",
        "publicProfileId",
        "profileMessage",
        "favoriteGames",
      ],
    },
    { table: "account", columns: ["userId"] },
    { table: "tournaments", columns: ["key", "game", "finalized_at_ms", "public_id", "published"] },
    { table: "tournament_entries", columns: ["id", "tournament_key", "account_id", "deleted"] },
    { table: "tournament_scores", columns: ["entry_id", "tournament_key", "games", "final_rank"] },
    { table: "guest_account_merges", columns: ["guest_id", "account_id"] },
    { table: "matches", columns: ["record_json"] },
    { table: "match_event_chunks", columns: ["events_json"] },
  ]);

  async function count(name: string, sql: string): Promise<number> {
    const [row] = await step(name, sql);
    return integer(row?.n, { file: "precheck", line: 1 }, "件数");
  }

  const rooms = await step(
    "room_index_open",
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
    wait[table] = await count(`wait:${table}`, `SELECT COUNT(*) AS n FROM ${table}${where}`);
  }
  const member = "EXISTS (SELECT 1 FROM account AS a WHERE a.userId = u.id)";
  const profiles = {
    duplicate_handle: await count(
      "duplicate_handle",
      `
      SELECT COUNT(*) AS n FROM (
        SELECT lower(CASE WHEN substr(${trimmed}, 1, 1) = '@'
          THEN substr(${trimmed}, 2) ELSE ${trimmed} END) AS handle
        FROM "user" WHERE ${trimmed} <> ''
        GROUP BY handle HAVING COUNT(*) > 1
      )`.trim(),
    ),
    invalid_created_at: await count(
      "invalid_created_at",
      `SELECT COUNT(*) AS n FROM "user" WHERE ${invalidTime("createdAt")}`,
    ),
    invalid_updated_at: await count(
      "invalid_updated_at",
      `SELECT COUNT(*) AS n FROM "user" WHERE ${invalidTime("updatedAt")}`,
    ),
    invalid_public_profile_id: await count(
      "invalid_public_profile_id",
      `
      SELECT COUNT(*) AS n FROM "user" WHERE ${invalidPublicProfileId}
    `.trim(),
    ),
    guest_handle: await count(
      "guest_handle",
      `
      SELECT COUNT(*) AS n FROM "user" AS u WHERE u.username <> '' AND
        NOT EXISTS (SELECT 1 FROM account AS a WHERE a.userId = u.id)
    `.trim(),
    ),
    profile_message_invalid: await count(
      "profile_message_invalid",
      `SELECT COUNT(*) AS n FROM "user" AS u
      WHERE ${member} AND trim(u.profileMessage, ${whitespace}) <> ''
        AND (length(trim(u.profileMessage, ${whitespace})) > 30
          OR instr(u.profileMessage, char(0)) > 0
          OR instr(u.profileMessage, char(10)) > 0 OR instr(u.profileMessage, char(13)) > 0
          OR lower(u.profileMessage) GLOB '*http*'
          OR lower(u.profileMessage) GLOB '*www.*'
          OR lower(u.profileMessage) GLOB '*[a-z0-9].[a-z][a-z]*')`,
    ),
    profile_favorite_games_invalid: await count(
      "profile_favorite_games_invalid",
      `SELECT COUNT(*) AS n FROM "user" AS u
      WHERE ${member} AND u.favoriteGames <> ''
        AND CASE WHEN json_valid(u.favoriteGames) THEN json_type(u.favoriteGames) <> 'array' ELSE 1 END`,
    ),
  };
  const finalizedEntries = `FROM tournament_entries AS e
    JOIN tournaments AS t ON t.key = e.tournament_key
    WHERE t.finalized_at_ms IS NOT NULL`;
  const tournaments = {
    tournament_merged_collision: await count(
      "tournament_merged_collision",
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
      "tournament_unknown_account",
      `SELECT COUNT(*) AS n ${finalizedEntries}
      AND e.account_id IS NOT NULL AND e.deleted = 0
      AND NOT EXISTS (SELECT 1 FROM "user" AS u WHERE u.id = e.account_id)`,
    ),
    tournament_unknown_game: await count(
      "tournament_unknown_game",
      `SELECT COUNT(*) AS n FROM tournaments WHERE finalized_at_ms IS NOT NULL
      AND (game IS NULL OR game NOT IN ('four-shogi', 'four-reversi', 'four-gomoku'))`,
    ),
    tournament_invalid_number: await count(
      "tournament_invalid_number",
      `SELECT COUNT(*) AS n FROM tournaments WHERE finalized_at_ms IS NOT NULL
      AND (public_id IS NULL OR typeof(public_id) <> 'integer' OR public_id < 1
        OR public_id IN (
          SELECT public_id FROM tournaments WHERE finalized_at_ms IS NOT NULL
          GROUP BY public_id HAVING COUNT(*) > 1
        ))`,
    ),
    tournament_unfinalized_published: await count(
      "tournament_unfinalized_published",
      "SELECT COUNT(*) AS n FROM tournaments WHERE published = 1 AND finalized_at_ms IS NULL",
    ),
  };
  const size = {
    matches_record_json: await count(
      "matches_record_json",
      "SELECT COALESCE(MAX(length(CAST(record_json AS BLOB))), 0) AS n FROM matches",
    ),
    match_event_chunks_events_json: await count(
      "match_event_chunks_events_json",
      "SELECT COALESCE(MAX(length(CAST(events_json AS BLOB))), 0) AS n FROM match_event_chunks",
    ),
  };
  const review = { room_index, profiles, tournaments, size };
  publishFile(work, "reports", "precheck.json", json({ wait, review }), true);
  for (const file of [progressFile, errorFile])
    rmSync(join(stagePath(work, "reports"), file), { force: true });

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
