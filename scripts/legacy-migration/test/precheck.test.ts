import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { assertSelect } from "../src/export.ts";
import { precheck } from "../src/precheck.ts";
import { emptyDatabase, fakeLegacyD1, legacyEnv, workspace } from "./work.ts";

test("旧版には SELECT だけを送り、残っている作業とプロフィールを別に知らせる", async () => {
  const db = emptyDatabase();
  db.exec(`
    CREATE TABLE room_index (status, closed, human_count);
    CREATE TABLE account_room_seats (id);
    CREATE TABLE match_participant_accounts (state);
    CREATE TABLE elo_rating_pending (id);
    CREATE TABLE skill_rating_pending (id);
    CREATE TABLE deleted_accounts (completed_at_ms);
    CREATE TABLE "user" (id, username, createdAt, updatedAt, publicProfileId);
    CREATE TABLE account (userId);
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
    room_index: {},
    ...pending,
    profiles: {
      duplicate_handle: 0,
      invalid_created_at: 0,
      invalid_updated_at: 0,
      invalid_public_profile_id: 0,
      guest_handle: 0,
    },
  });

  db.exec(`
    INSERT INTO "user" VALUES
      ('member', char(9) || '@Private_Name' || char(12288), 100000000000, '2026-12-22T00:00:00Z', 'ABCDEF00-0000-4000-8000-000000000001'),
      ('guest', 'private_name', 99999999999, '1700000000000', 'invalid0-0000-4000-8000-000000000001'),
      ('unknown', '', 100000000000000, 100000000000, NULL),
      ('null', NULL, 1.5, NULL, NULL);
    INSERT INTO account VALUES ('member');
  `);
  print.mockClear();
  expect(await run()).toBe(1);
  const profileWarning =
    "変換で止まるか除かれる見込み（duplicate_handle、invalid_created_at、invalid_updated_at、invalid_public_profile_id、guest_handle）";
  expect(print.mock.calls).toEqual([["待たずに進める"], [profileWarning]]);
  expect(report()).toMatchObject({
    profiles: {
      duplicate_handle: 1,
      invalid_created_at: 3,
      invalid_updated_at: 2,
      invalid_public_profile_id: 1,
      guest_handle: 1,
    },
  });

  db.exec(`
    INSERT INTO room_index VALUES
      ('private-active', 0, 2), ('private-active', 0, 1), ('private-active', 1, 2),
      ('private-waiting', 0, 1), ('private-waiting', 0, 0);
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
    [profileWarning],
  ]);
  expect(report()).toMatchObject({
    room_index: { "private-active": 2, "private-waiting": 1 },
    account_room_seats: 1,
    match_participant_accounts: 1,
    elo_rating_pending: 1,
    skill_rating_pending: 1,
    deleted_accounts: 1,
  });
  expect(queries.length).toBeGreaterThan(0);
  for (const { sql } of queries) expect(() => assertSelect(sql)).not.toThrow();
});

test("列がなければ件数を数える前に止まる", async () => {
  const db = emptyDatabase();
  db.exec("CREATE TABLE room_index (status, closed)");
  const { fetcher, queries } = fakeLegacyD1(db);
  await expect(precheck(workspace(), fetcher, legacyEnv)).rejects.toThrow(
    "room_index:1: 列 human_count が必要",
  );
  expect(queries).toEqual([
    { sql: "SELECT name FROM pragma_table_info(?)", params: ["room_index"] },
  ]);
});
