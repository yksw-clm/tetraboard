import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { assertSelect, redactedDetail } from "../src/export.ts";
import { invalidPublicProfileId, precheck } from "../src/precheck.ts";
import { emptyDatabase, fakeLegacyD1, legacyEnv, workspace } from "./work.ts";

const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

test("旧版には SELECT だけを送り、待てば消える数とリハーサルで確かめる数を別に知らせる", async () => {
  const db = emptyDatabase();
  db.exec(`
    CREATE TABLE room_index (status, closed, human_count);
    CREATE TABLE account_room_seats (id);
    CREATE TABLE match_participant_accounts (state);
    CREATE TABLE elo_rating_pending (id);
    CREATE TABLE skill_rating_pending (id);
    CREATE TABLE deleted_accounts (completed_at_ms);
    CREATE TABLE "user" (id, username, createdAt, updatedAt, publicProfileId, profileMessage, favoriteGames);
    CREATE TABLE account (userId);
    CREATE TABLE tournaments (key, game, finalized_at_ms, public_id, published);
    CREATE TABLE tournament_entries (id, tournament_key, account_id, deleted);
    CREATE TABLE tournament_scores (entry_id, tournament_key, games, final_rank);
    CREATE TABLE matches (record_json);
    CREATE TABLE match_event_chunks (events_json);
    CREATE TABLE guest_account_merges (guest_id, account_id);
  `);
  const { fetcher, queries } = fakeLegacyD1(db);
  const work = workspace();
  const print = vi.fn<(line: string) => void>();
  const run = () => precheck(work, fetcher, legacyEnv, print);
  const report = () => JSON.parse(readFileSync(join(work, "reports/precheck.json"), "utf8"));
  const pending = {
    account_room_seats: 0,
    match_participant_accounts: 0,
    elo_rating_pending: 0,
    skill_rating_pending: 0,
    deleted_accounts: 0,
  };
  expect(await run()).toBe(0);
  expect(print.mock.calls).toEqual([["待たずに進める"]]);
  expect(report()).toEqual({
    wait: { room_index: 0, ...pending },
    review: {
      room_index: {},
      size: { matches_record_json: 0, match_event_chunks_events_json: 0 },
      tournaments: {
        tournament_merged_collision: 0,
        tournament_unknown_account: 0,
        tournament_unknown_game: 0,
        tournament_invalid_number: 0,
        tournament_unfinalized_published: 0,
      },
      profiles: {
        duplicate_handle: 0,
        invalid_created_at: 0,
        invalid_updated_at: 0,
        invalid_public_profile_id: 0,
        guest_handle: 0,
        profile_message_invalid: 0,
        profile_favorite_games_invalid: 0,
      },
    },
  });

  db.exec(`
    INSERT INTO "user" (id, username, createdAt, updatedAt, publicProfileId) VALUES
      ('member', char(9) || '@Private_Name' || char(12288), 100000000000, '2026-12-22T00:00:00Z', 'ABCDEF00-0000-4000-8000-000000000001'),
      ('guest', 'private_name', 99999999999, '1700000000000', 'invalid0-0000-4000-8000-000000000001'),
      ('unknown', '', 100000000000000, 100000000000, NULL),
      ('null', NULL, 1.5, NULL, NULL);
    INSERT INTO account VALUES ('member');
    INSERT INTO "user" (id, createdAt, updatedAt, profileMessage, favoriteGames)
      VALUES ('empty-member', 1700000000000, 1700000000000, '', '');
    INSERT INTO account VALUES ('empty-member');
    UPDATE "user" SET profileMessage = 'https://example.test', favoriteGames = '[' WHERE id = 'member';
    INSERT INTO room_index VALUES ('waiting', 0, 1), ('waiting', 0, 0), ('waiting', 1, 1);
    INSERT INTO tournaments VALUES
      ('final', 'four-shogi', 1, 1, 1), ('other', 'four-reversi', 1, 2, 1),
      ('third', 'four-gomoku', 1, 2, 1), ('bad', 'unsupported-game', 1, 3, 1),
      ('missing-number', 'four-shogi', 1, NULL, 1), ('zero-number', 'four-shogi', 1, 0, 1),
      ('fractional-number', 'four-shogi', 1, 1.5, 1), ('text-number', 'four-shogi', 1, '4', 1),
      ('unfinished', 'unsupported-game', NULL, 1, 1), ('draft', 'four-shogi', NULL, NULL, 0);
    INSERT INTO tournament_entries VALUES
      ('final-guest', 'final', 'guest', 0), ('final-member', 'final', 'member', 0),
      ('final-missing', 'final', 'missing', 0), ('final-deleted', 'final', 'deleted', 1), ('final-null', 'final', NULL, 0),
      ('other-guest', 'other', 'guest', 0), ('other-member', 'other', 'member', 1),
      ('third-guest', 'third', 'guest', 0), ('third-member', 'third', 'member', 0),
      ('unfinished-guest', 'unfinished', 'guest', 0), ('unfinished-member', 'unfinished', 'member', 0),
      ('unfinished-missing', 'unfinished', 'missing', 0);
    INSERT INTO tournament_scores VALUES
      ('final-guest', 'final', 2, 1), ('final-member', 'final', 1, 2),
      ('other-guest', 'other', 1, 1), ('other-member', 'other', 1, 2),
      ('third-guest', 'third', 0, 1), ('third-member', 'third', 1, NULL),
      ('unfinished-guest', 'unfinished', 1, 1), ('unfinished-member', 'unfinished', 1, 2);
    INSERT INTO matches VALUES ('12345'), ('日本');
    INSERT INTO match_event_chunks VALUES ('12345678'), ('日本語'), (NULL);
    INSERT INTO guest_account_merges VALUES ('guest', 'member');
  `);
  print.mockClear();
  expect(await run()).toBe(0);
  const reviewWarning =
    "リハーサルで確かめる（変換で止まるか除かれる見込み）: room_index、duplicate_handle、invalid_created_at、invalid_updated_at、invalid_public_profile_id、guest_handle、profile_message_invalid、profile_favorite_games_invalid、tournament_merged_collision、tournament_unknown_account、tournament_unknown_game、tournament_invalid_number、tournament_unfinalized_published";
  expect(print.mock.calls).toEqual([["待たずに進める"], [reviewWarning]]);
  expect(report()).toMatchObject({
    wait: { room_index: 0, ...pending },
    review: {
      room_index: { waiting: 2 },
      size: { matches_record_json: 6, match_event_chunks_events_json: 9 },
      tournaments: {
        tournament_merged_collision: 1,
        tournament_unknown_account: 1,
        tournament_unknown_game: 1,
        tournament_invalid_number: 6,
        tournament_unfinalized_published: 1,
      },
      profiles: {
        duplicate_handle: 1,
        invalid_created_at: 3,
        invalid_updated_at: 2,
        invalid_public_profile_id: 1,
        guest_handle: 1,
        profile_message_invalid: 1,
        profile_favorite_games_invalid: 1,
      },
    },
  });

  db.exec(`
    INSERT INTO room_index VALUES
      ('playing', 0, 2), ('playing', 0, 1), ('playing', 1, 2), ('playing', 0, 0);
    INSERT INTO account_room_seats VALUES (1);
    INSERT INTO match_participant_accounts VALUES ('pending'), ('saved');
    INSERT INTO elo_rating_pending VALUES (1);
    INSERT INTO skill_rating_pending VALUES (1);
    INSERT INTO deleted_accounts VALUES (NULL), (1);
  `);
  print.mockClear();
  expect(await run()).toBe(1);
  expect(print.mock.calls).toEqual([
    [
      "待つ（room_index、account_room_seats、match_participant_accounts、elo_rating_pending、skill_rating_pending、deleted_accounts）",
    ],
    [reviewWarning],
  ]);
  expect(report()).toMatchObject({
    wait: {
      room_index: 3,
      account_room_seats: 1,
      match_participant_accounts: 1,
      elo_rating_pending: 1,
      skill_rating_pending: 1,
      deleted_accounts: 1,
    },
    review: { room_index: { waiting: 2 } },
  });
  expect(queries.length).toBeGreaterThan(0);
  for (const { sql } of queries) expect(() => assertSelect(sql)).not.toThrow();
});

test("列がなければ件数を数える前に止まる", async () => {
  const db = emptyDatabase();
  db.exec("CREATE TABLE room_index (closed)");
  const { fetcher, queries } = fakeLegacyD1(db);
  await expect(precheck(workspace(), fetcher, legacyEnv)).rejects.toThrow(
    "room_index:1: 列 status が必要",
  );
  expect(queries).toEqual([
    { sql: "SELECT name FROM pragma_table_info(?)", params: ["room_index"] },
  ]);
});

function precheckTables() {
  const db = emptyDatabase();
  db.exec(`
    CREATE TABLE room_index (status, closed, human_count);
    CREATE TABLE account_room_seats (id);
    CREATE TABLE match_participant_accounts (state);
    CREATE TABLE elo_rating_pending (id);
    CREATE TABLE skill_rating_pending (id);
    CREATE TABLE deleted_accounts (completed_at_ms);
    CREATE TABLE "user" (id, username, createdAt, updatedAt, publicProfileId, profileMessage, favoriteGames);
    CREATE TABLE account (userId);
    CREATE TABLE tournaments (key, game, finalized_at_ms, public_id, published);
    CREATE TABLE tournament_entries (id, tournament_key, account_id, deleted);
    CREATE TABLE tournament_scores (entry_id, tournament_key, games, final_rank);
    CREATE TABLE matches (record_json);
    CREATE TABLE match_event_chunks (events_json);
    CREATE TABLE guest_account_merges (guest_id, account_id);
  `);
  return db;
}

test("D1 が失敗した文の番号と伏せた文面を reports にだけ残し、流し直しでは通った文を送らない", async () => {
  const db = precheckTables();
  const { fetcher: inner, queries } = fakeLegacyD1(db);
  let fail = true;
  const fetcher: typeof fetch = async (input, request) => {
    const { sql } = JSON.parse(String(request?.body)) as { sql: string };
    if (fail && sql.includes("FROM elo_rating_pending")) {
      queries.push(JSON.parse(String(request?.body)));
      return Response.json(
        {
          success: false,
          errors: [{ code: 7500, message: "D1_ERROR: bad value 'fictional-secret': SQLITE_ERROR" }],
        },
        { status: 400 },
      );
    }
    return inner(input, request);
  };
  const work = workspace();
  const reports = join(work, "reports");
  const error = await precheck(work, fetcher, legacyEnv, () => {}).catch((e: unknown) => e);
  expect(String(error)).toMatch(/precheck:19: Cloudflare: 7500$/u);
  expect(String(error)).not.toContain("fictional-secret");
  expect(exists(join(reports, "precheck.json"))).toBe(false);
  expect(JSON.parse(readFileSync(join(reports, "precheck-error.json"), "utf8"))).toEqual({
    step: 19,
    name: "wait:elo_rating_pending",
    codes: [7500],
    detail: "D1_ERROR: bad value ?: SQLITE_ERROR",
  });
  const sent = queries.length;
  expect(sent).toBe(19);

  fail = false;
  expect(await precheck(work, fetcher, legacyEnv, () => {})).toBe(0);
  // 通った 18 文は送らず、失敗した文から先だけを送る。
  expect(queries.slice(sent)[0]?.sql).toContain("FROM elo_rating_pending");
  const resumed = queries.length - sent;
  expect(exists(join(reports, "precheck-progress.json"))).toBe(false);
  expect(exists(join(reports, "precheck-error.json"))).toBe(false);
  const report = readFileSync(join(reports, "precheck.json"), "utf8");

  // 初めから流したときと同じレポートになり、送る文の数は通った分だけ少ない。
  const fresh = workspace();
  const { fetcher: again, queries: all } = fakeLegacyD1(db);
  expect(await precheck(fresh, again, legacyEnv, () => {})).toBe(0);
  expect(readFileSync(join(fresh, "reports/precheck.json"), "utf8")).toBe(report);
  expect(resumed).toBe(all.length - 18);
});

test("検査の違反で止まったときは控えを残さず、初めから流す", async () => {
  const db = precheckTables();
  db.exec("ALTER TABLE account RENAME COLUMN userId TO other");
  const { fetcher, queries } = fakeLegacyD1(db);
  const work = workspace();
  await expect(precheck(work, fetcher, legacyEnv)).rejects.toThrow("account:1: 列 userId が必要");
  expect(exists(join(work, "reports/precheck-progress.json"))).toBe(false);
  db.exec("ALTER TABLE account RENAME COLUMN other TO userId");
  const before = queries.length;
  expect(await precheck(work, fetcher, legacyEnv, () => {})).toBe(0);
  expect(queries[before]).toEqual({
    sql: "SELECT name FROM pragma_table_info(?)",
    params: ["room_index"],
  });
});

test("誤りの文面は引用符の中を伏せ、200 文字に切る", () => {
  expect(redactedDetail([`no such column: "a b" near 'x''y' and \`z\``])).toBe(
    "no such column: ? near ? and ?",
  );
  expect(redactedDetail(["x".repeat(500)])).toHaveLength(200);
});

test("公開プロフィール ID の形の判定は、長い GLOB の型を使っていた前の文と同じ", () => {
  const hex = "[0-9A-Fa-f]";
  const uuid = [8, 4, 4, 4, 12].map((length) => hex.repeat(length)).join("-");
  const before = `publicProfileId IS NOT NULL AND
        (typeof(publicProfileId) <> 'text' OR length(CAST(publicProfileId AS BLOB)) <> 36
          OR publicProfileId NOT GLOB '${uuid}')`;
  const valid = "0123abcd-ef45-6789-ABCD-ef0123456789";
  const fixed: unknown[] = [
    valid,
    valid.toLowerCase(),
    valid.toUpperCase(),
    valid.slice(1),
    valid + "0",
    valid.replace("-", "0").replace("0123", "0-23"),
    valid.replace(/-/gu, "0").slice(0, 32),
    "0123abcd0ef45-6789-ABCD-ef012345678",
    "0123abcd-ef45-6789-ABCD-ef012345678-",
    "0123abcd-ef45-6789-ABCD-ef0123456-89",
    valid.replace("a", "g"),
    valid.replace("a", " "),
    valid.replace("0", "０"),
    valid.replace("-", "－"),
    valid.slice(0, 35) + "é",
    "",
    " ".repeat(36),
    "-".repeat(36),
    null,
    12345,
    1.5,
    new TextEncoder().encode(valid),
  ];
  const alphabet = ["0", "9", "a", "f", "A", "F", "g", "-", "０", " "];
  let seed = 7;
  const random = () => (seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31;
  const generated = Array.from({ length: 3000 }, () => {
    const characters = [...valid];
    for (let change = Math.floor(random() * 4); change >= 0; change--)
      characters[Math.floor(random() * 36)] = alphabet[Math.floor(random() * alphabet.length)]!;
    return characters.join("");
  });
  const db = emptyDatabase();
  db.exec('CREATE TABLE "user" (publicProfileId)');
  const insert = db.prepare('INSERT INTO "user" VALUES (?)');
  for (const value of [...fixed, ...generated]) insert.run(value as never);
  const flags = (condition: string) =>
    db
      .prepare(`SELECT rowid, (${condition}) AS bad FROM "user" ORDER BY rowid`)
      .all()
      .map(({ bad }) => bad);
  const expected = flags(before);
  expect(flags(invalidPublicProfileId)).toEqual(expected);
  // 正しい形と、正しくない形の両方が入っている。
  expect(expected.filter((bad) => bad === 0).length).toBeGreaterThan(3);
  expect(expected.filter((bad) => bad === 1).length).toBeGreaterThan(fixed.length - 6);
});
