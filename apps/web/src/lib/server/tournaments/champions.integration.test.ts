import { env } from "cloudflare:workers";
import { beforeEach, expect, test } from "vitest";
import { championsStatement, readChampions, roomChampions } from "./champions.ts";

const db = env.DB;
const now = Date.now();
const DAY = 86_400_000;
let number = 1;

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM tournament_results"),
    db.prepare("DELETE FROM tournaments"),
    db.prepare("DELETE FROM legacy_tournament_results"),
    db.prepare("DELETE FROM legacy_tournaments"),
    db.prepare("DELETE FROM account_suspensions WHERE account_id LIKE 'champ-%'"),
    db.prepare("DELETE FROM deleted_accounts WHERE account_id LIKE 'champ-%'"),
    db.prepare("DELETE FROM account_merges WHERE source_account_id LIKE 'champ-%'"),
    db.prepare(`INSERT OR IGNORE INTO accounts VALUES
      ('champ-a', 0), ('champ-b', 0), ('champ-c', 0), ('champ-d', 0), ('champ-guest', 0)`),
  ]);
});

function tournament(
  id: string,
  daysAgo: number,
  { game = "four-shogi", state = "finalized" }: { game?: string; state?: string } = {},
) {
  const startsAt = now - daysAgo * DAY;
  return db
    .prepare(`INSERT INTO tournaments
      (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, finalized_at, created_at)
      VALUES (?1, ?2, ?3, 'special', ?4, ?4 + 7200000, '{}', ?5, ?6, 0)`)
    .bind(
      id,
      number++,
      game,
      startsAt,
      state === "cancelled" ? startsAt - DAY : null,
      state === "finalized" ? startsAt + 7_300_000 : null,
    );
}

function result(tournamentId: string, accountId: string, rank: number) {
  return db
    .prepare(`INSERT INTO tournament_results
      (tournament_id, account_id, rank, units, games, rank_sum, knockouts, firsts, seconds, thirds, fourths)
      VALUES (?, ?, ?, 60, 1, ?, NULL, 1, 0, 0, 0)`)
    .bind(tournamentId, accountId, rank, rank);
}

async function champions(game = "four-shogi") {
  const { results } = await championsStatement(db, game, now).all();
  return readChampions(results, now).map(({ id }) => id);
}

test("いちばん新しく確定した回の 1 位を、同率なら全員出す", async () => {
  await db.batch([
    tournament("old", 14),
    tournament("last", 7),
    tournament("other-game", 1, { game: "four-reversi" }),
    result("old", "champ-d", 1),
    result("last", "champ-a", 1),
    result("last", "champ-b", 1),
    result("last", "champ-c", 1),
    result("last", "champ-d", 1),
    result("other-game", "champ-c", 1),
  ]);
  expect(await champions()).toEqual(["champ-a", "champ-b", "champ-c", "champ-d"]);
  expect(await champions("four-reversi")).toEqual(["champ-c"]);
});

test("中止した回と、確定していない回は数えず、前の優勝者が続く", async () => {
  await db.batch([
    tournament("last", 7),
    tournament("cancelled", 1, { state: "cancelled" }),
    tournament("running", 0, { state: "running" }),
    result("last", "champ-a", 1),
    result("last", "champ-b", 2),
  ]);
  expect(await champions()).toEqual(["champ-a"]);
});

test("だれも指さずに確定した回（不成立）のあとは、だれも出さない", async () => {
  await db.batch([tournament("last", 14), tournament("empty", 7), result("last", "champ-a", 1)]);
  expect(await champions()).toEqual([]);
});

test("停止中と退会した人は出さず、統合したゲストは統合先で 1 人にする", async () => {
  await db.batch([
    tournament("last", 7),
    result("last", "champ-a", 1),
    result("last", "champ-b", 1),
    result("last", "champ-c", 1),
    result("last", "champ-guest", 1),
    db.prepare("INSERT INTO account_merges VALUES ('champ-guest', 'champ-d', 0)"),
    result("last", "champ-d", 1),
    db
      .prepare(
        "INSERT INTO account_suspensions VALUES ('champ-a', 'spam', 0, NULL, 'admin'), ('champ-b', 'spam', 0, ?, 'admin')",
      )
      .bind(now - 1),
    db.prepare("INSERT INTO deleted_accounts VALUES ('champ-c', 0)"),
  ]);
  // champ-b の停止は終わっている。
  expect(await champions()).toEqual(["champ-b", "champ-d"]);
});

test("旧版の大会は、新版の大会が 1 回も確定していないときだけ見る", async () => {
  await db.batch([
    db.prepare(`INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at)
      VALUES ('legacy-old', '大会', 'four-shogi', NULL, NULL, 1),
             ('legacy-last', '大会', 'four-shogi', NULL, NULL, 2)`),
    db.prepare(`INSERT INTO legacy_tournament_results VALUES
      ('legacy-old', 'champ-a', 1, 12, 1), ('legacy-last', 'champ-b', 1, 12, 1)`),
  ]);
  expect(await champions()).toEqual(["champ-b"]);
  await db.batch([tournament("first", 1), result("first", "champ-c", 1)]);
  expect(await champions()).toEqual(["champ-c"]);
});

test("大会のデータがなければ何も出さず、大会が増えても読む行が増えない", async () => {
  const empty = await championsStatement(db, "four-shogi", now).all();
  expect(empty.results).toEqual([]);
  expect(empty.meta.rows_read).toBeLessThanOrEqual(2);

  await db.batch([
    tournament("older", 2),
    tournament("last", 1),
    result("older", "champ-b", 1),
    result("last", "champ-a", 1),
  ]);
  const before = await championsStatement(db, "four-shogi", now).all();
  await db
    .prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 200)
      INSERT INTO tournaments (id, number, game_id, kind, starts_at, ends_at, settings, finalized_at, created_at)
      SELECT 'old-' || i, 2000 + i, 'four-shogi', 'special', ?1 - i * ?2, ?1 - i * ?2 + 1, '{}', ?1 - i * ?2 + 2, 0
      FROM n`)
    .bind(now - 30 * DAY, DAY)
    .run();
  await db
    .prepare(`INSERT INTO tournament_results
      (tournament_id, account_id, rank, units, games, rank_sum, knockouts, firsts, seconds, thirds, fourths)
      SELECT id, 'champ-b', 1, 60, 1, 1, NULL, 1, 0, 0, 0 FROM tournaments WHERE id LIKE 'old-%'`)
    .run();
  const after = await championsStatement(db, "four-shogi", now).all();
  expect(readChampions(after.results, now).map(({ id }) => id)).toEqual(["champ-a"]);
  expect(after.meta.rows_read).toBeLessThanOrEqual(before.meta.rows_read);
});

test("ルームは、大会を閉じている間と毎週の大会のないゲームでは読まない", async () => {
  await db.batch([
    tournament("last", 1),
    tournament("gomoku", 1, { game: "four-gomoku" }),
    result("last", "champ-a", 1),
    result("gomoku", "champ-b", 1),
  ]);
  expect(await roomChampions(db, "four-shogi", true, now)).toEqual(["champ-a"]);
  expect(await roomChampions(db, "four-shogi", false, now)).toEqual([]);
  expect(await roomChampions(db, "four-gomoku", true, now)).toEqual([]);
});
