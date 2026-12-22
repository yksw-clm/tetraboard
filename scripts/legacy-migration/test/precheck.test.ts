import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { assertSelect } from "../src/export.ts";
import { precheck } from "../src/precheck.ts";
import { emptyDatabase, fakeLegacyD1, legacyEnv, workspace } from "./work.ts";

test("旧版には SELECT だけを送り、待てば消える数とリハーサルで確かめる数を別に知らせる", async () => {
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
    CREATE TABLE tournaments (key, game, finalized_at_ms);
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
      },
      profiles: {
        duplicate_handle: 0,
        invalid_created_at: 0,
        invalid_updated_at: 0,
        invalid_public_profile_id: 0,
        guest_handle: 0,
      },
    },
  });

  db.exec(`
    INSERT INTO "user" VALUES
      ('member', char(9) || '@Private_Name' || char(12288), 100000000000, '2026-12-22T00:00:00Z', 'ABCDEF00-0000-4000-8000-000000000001'),
      ('guest', 'private_name', 99999999999, '1700000000000', 'invalid0-0000-4000-8000-000000000001'),
      ('unknown', '', 100000000000000, 100000000000, NULL),
      ('null', NULL, 1.5, NULL, NULL);
    INSERT INTO account VALUES ('member');
    INSERT INTO room_index VALUES ('waiting', 0, 1), ('waiting', 0, 0), ('waiting', 1, 1);
    INSERT INTO tournaments VALUES
      ('final', 'four-shogi', 1), ('other', 'four-reversi', 1), ('third', 'four-gomoku', 1),
      ('bad', 'unsupported-game', 1), ('unfinished', 'unsupported-game', NULL);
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
    "リハーサルで確かめる（変換で止まるか除かれる見込み）: room_index、duplicate_handle、invalid_created_at、invalid_updated_at、invalid_public_profile_id、guest_handle、tournament_merged_collision、tournament_unknown_account、tournament_unknown_game";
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
      },
      profiles: {
        duplicate_handle: 1,
        invalid_created_at: 3,
        invalid_updated_at: 2,
        invalid_public_profile_id: 1,
        guest_handle: 1,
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
