import { env } from "cloudflare:workers";
import { entryClosesAt } from "@tetraboard/tournament";
import { beforeEach, expect, test } from "vitest";
import { load as detailLoad } from "../../../routes/(app)/tournaments/[id]/+page.server.ts";
import { load as listLoad } from "../../../routes/(app)/tournaments/+page.server.ts";
import { readTournament, readTournaments } from "./reads.ts";

const now = Date.UTC(2026, 11, 26, 11);
const db = env.DB;

beforeEach(async () => {
  await db.batch([
    db.prepare("DELETE FROM legacy_tournament_results"),
    db.prepare("DELETE FROM legacy_tournaments"),
    db.prepare("DELETE FROM tournament_results"),
    db.prepare("DELETE FROM tournament_points"),
    db.prepare("DELETE FROM tournaments"),
  ]);
});

function modern(
  number: number,
  offset: number,
  {
    game = "four-shogi",
    cancelled = false,
    finalized = false,
  }: { game?: string; cancelled?: boolean; finalized?: boolean } = {},
) {
  return db
    .prepare(`INSERT INTO tournaments
    (id, number, game_id, kind, starts_at, ends_at, settings, cancelled_at, finalized_at, created_at)
    VALUES (?, ?, ?, 'special', ?, ?, '{"timeControl":{"mainMs":300000,"byoyomiMs":0}}', ?, ?, 0)`)
    .bind(
      `modern-${number}`,
      number,
      game,
      now + offset,
      now + offset + 100,
      cancelled ? 1 : null,
      finalized ? 1 : null,
    );
}

function legacy(
  id: string,
  number: number | null,
  offset: number,
  game = "four-shogi",
  noStart = false,
) {
  return db
    .prepare(`INSERT INTO legacy_tournaments (id, number, game_id, name, starts_at, ends_at, finalized_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(
      id,
      number,
      game,
      `旧版の大会 ${id}`,
      noStart ? null : now + offset,
      noStart ? null : now + offset + 100,
      now + offset,
    );
}

function refreshTimes(offset: number) {
  const startsAt = now + offset;
  return [startsAt, entryClosesAt(startsAt, startsAt + 100), startsAt + 100];
}

function result(tournament: string, account: string, rank: number, units = 60) {
  return db
    .prepare("INSERT INTO legacy_tournament_results VALUES (?, ?, ?, ?, 3)")
    .bind(tournament, account, rank, units);
}

function person(id: string, name: string) {
  return [
    db.prepare("INSERT INTO accounts VALUES (?, 0)").bind(id),
    db
      .prepare("INSERT INTO profiles (account_id, display_name, updated_at) VALUES (?, ?, 0)")
      .bind(id, name),
  ];
}

test("開催中・結果待ち・次の 2 件・終了の一覧を振り分け、統合後の人数と優勝者を読む", async () => {
  await db.batch([
    modern(101, -1000),
    modern(102, 0),
    modern(103, 100, { cancelled: true }),
    modern(104, 200),
    modern(105, 300),
    modern(106, -2000, { finalized: true, game: "four-reversi" }),
    modern(108, -2100, { finalized: true }),
    finalResult(106, "archive-a", 2),
    finalResult(106, "archive-source", 1),
    finalResult(106, "archive-b", 1),
    modern(107, -100, { cancelled: true }),
    legacy("archive", 99, -100, "four-gomoku", true),
    legacy("rehearsal", null, -99),
    ...person("archive-a", "最初の優勝者"),
    ...person("archive-b", "同率優勝"),
    ...person("archive-source", "統合前"),
    db.prepare("INSERT INTO account_merges VALUES ('archive-source', 'archive-a', 0)"),
    result("archive", "archive-a", 1),
    result("archive", "archive-b", 1),
    result("archive", "archive-source", 1),
  ]);

  const data = await readTournaments(db, new URLSearchParams("game=unknown"), now);
  expect(data.game).toBeNull();
  expect(data.live.map(({ number, status }) => [number, status])).toEqual([
    [101, "closing"],
    [102, "running"],
  ]);
  expect(data.upcoming.map(({ number, status }) => [number, status])).toEqual([
    [103, "cancelled"],
    [104, "upcoming"],
  ]);
  // 開いたままの一覧を読み直す時刻。中止と確定の回は入れない。
  expect(data.refreshAt).toEqual([
    ...refreshTimes(-1000),
    ...refreshTimes(0),
    ...refreshTimes(200),
  ]);
  expect(data.history.map(({ number }) => number)).toEqual([107, 99, 106, 108]);
  expect(data.history[0]).toMatchObject({ cancelled: true, winner: null, people: null });
  expect(data.history[1]).toMatchObject({
    people: 2,
    winner: { name: "最初の優勝者" },
    otherWinners: 1,
  });
  expect(data.history[2]).toMatchObject({
    winner: { name: "最初の優勝者" },
    people: 2,
    otherWinners: 1,
  });
  expect(data.history[3]).toMatchObject({ winner: null, people: 0 });
  const filtered = await readTournaments(db, new URLSearchParams("game=four-gomoku"), now);
  expect(filtered.history.map(({ number }) => number)).toEqual([99]);
  expect(filtered.games.toSorted()).toEqual(["four-gomoku", "four-reversi", "four-shogi"]);
});

test("終了分は count を 20 件刻みで追加し、500 件までにする", async () => {
  await db
    .prepare(`WITH RECURSIVE seq(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM seq WHERE i < 501)
    INSERT INTO legacy_tournaments (id, number, game_id, name, finalized_at)
    SELECT 'paged-' || i, i + 1000, 'four-shogi', '過去の大会', i FROM seq`)
    .run();
  const read = (count: string) => readTournaments(db, new URLSearchParams({ count }), now);
  expect(await read("19")).toMatchObject({ history: { length: 20 }, more: 40 });
  expect(await read("41")).toMatchObject({ history: { length: 40 }, more: 60 });
  expect(await read("999999")).toMatchObject({ history: { length: 500 }, more: null });
});

test("詳細は番号で新版を優先し、次の中止でない回を読む", async () => {
  await db.batch([
    modern(201, 100),
    modern(202, 200, { cancelled: true }),
    modern(203, 300),
    legacy("same-number", 201, -100),
  ]);
  expect(await readTournament(db, "201", null, now)).toMatchObject({
    version: "current",
    event: {
      number: 201,
      status: "upcoming",
      title: "第201回 四人将棋大会",
      clock: "5分・切れ負け",
    },
    next: { number: 203 },
    refreshAt: refreshTimes(100),
  });
});

test("旧版の順位は統合先の最上位だけを残し、退会と本人、ゲストかを表示用に読む", async () => {
  await db.batch([
    legacy("results", 199, -1000),
    ...person("result-guest", "ゲストの結果"),
    ...person("result-source", "統合前の結果"),
    ...person("result-deleted", "退会前の名前"),
    ...person("result-member", "ログインした人"),
    db.prepare("INSERT INTO account_merges VALUES ('result-source', 'result-guest', 0)"),
    db.prepare("INSERT INTO deleted_accounts VALUES ('result-deleted', 0)"),
    db.prepare(
      "INSERT INTO account_identities VALUES ('google', 'tournament-member', 'result-member', 0)",
    ),
    result("results", "result-source", 1, 120),
    result("results", "result-guest", 3),
    result("results", "result-deleted", 4),
    result("results", "result-member", 4),
  ]);
  const data = await readTournament(db, "199", "result-source", now);
  expect(data).toMatchObject({
    version: "legacy",
    guest: true,
    standings: [
      { key: "result-guest", rank: 1, own: true, units: 120, player: { name: "ゲストの結果" } },
      {
        key: "result-deleted",
        rank: 4,
        own: false,
        player: { name: "退会したプレイヤー", avatar: { kind: "preset" } },
      },
      { key: "result-member", rank: 4, own: false },
    ],
  });
  expect(await readTournament(db, "199", "result-member", now)).toMatchObject({ guest: false });
});

test("ページの応答を検索から外し、形式の違う番号と存在しない番号は 404 にする", async () => {
  const headers: Record<string, string> = {};
  const setHeaders = (values: Record<string, string>) => Object.assign(headers, values);
  const listEvent = {
    url: new URL("https://example.com/tournaments"),
    setHeaders,
    depends: () => {},
  } as unknown as Parameters<typeof listLoad>[0];
  await listLoad(listEvent);
  expect(headers["X-Robots-Tag"]).toBe("noindex");
  for (const id of ["0", "01", "1e3", "2x", "999999", "90071992547409933"]) {
    const event = {
      params: { id },
      locals: {},
      setHeaders,
      depends: () => {},
    } as unknown as Parameters<typeof detailLoad>[0];
    await expect(detailLoad(event)).rejects.toMatchObject({ status: 404 });
  }
});

function finalResult(
  number: number,
  account: string,
  rank: number,
  knockouts: number | null = null,
) {
  return db
    .prepare("INSERT INTO tournament_results VALUES (?, ?, ?, 60, 2, 4, ?, 1, 0, 1, 0)")
    .bind(`modern-${number}`, account, rank, knockouts);
}

function point(
  number: number,
  account: string,
  rank: number,
  units: number,
  knockouts: number | null = null,
) {
  return db
    .prepare("INSERT INTO tournament_points VALUES (?, ?, ?, ?, ?, ?)")
    .bind(`${number}-${account}`, account, `modern-${number}`, rank, units, knockouts);
}

test.each([
  [301, 0, "running"],
  [302, -100, "closing"],
] as const)("暫定順位で対象の点を統合し本人の行を示す（%s）", async (number, offset, status) => {
  const player = (name: string) => `${number}-${name}`;
  await db.batch([
    modern(number, offset),
    ...person(player("viewer"), "統合先"),
    ...person(player("other"), "別の参加者"),
    ...person(player("stopped"), "停止中"),
    db
      .prepare("INSERT INTO account_merges VALUES (?, ?, 0)")
      .bind(player("source"), player("viewer")),
    db
      .prepare("INSERT INTO account_suspensions VALUES (?, 'spam', ?, NULL, 'admin')")
      .bind(player("stopped"), now),
    db.prepare("INSERT INTO deleted_accounts VALUES (?, 0)").bind(player("deleted")),
    point(number, player("viewer"), 1, 60, 2),
    point(number, player("source"), 3, 24, 1),
    point(number, player("other"), 1, 60, 1),
    point(number, player("deleted"), 1, 120),
    point(number, player("stopped"), 1, 120),
  ]);
  const data = await readTournament(db, String(number), player("source"), now);
  expect(data).toMatchObject({
    people: 2,
    event: { status },
    guest: true,
    standings: [
      {
        rank: 1,
        own: true,
        player: { name: "統合先" },
        units: 84,
        games: 2,
        firsts: 1,
        knockouts: 3,
        rankSum: 4,
      },
      { rank: 2, own: false, player: { name: "別の参加者" } },
    ],
  });
});

test("開催中の順位表では、いちばん新しく確定した回の優勝者に「前回優勝」を付ける", async () => {
  await db.batch([
    modern(310, -1000, { finalized: true }),
    modern(311, 0),
    ...person("previous-winner", "前回の優勝者"),
    ...person("previous-other", "ほかの人"),
    db.prepare(`INSERT INTO tournament_results
      (tournament_id, account_id, rank, units, games, rank_sum, knockouts, firsts, seconds, thirds, fourths)
      VALUES ('modern-310', 'previous-winner', 1, 60, 1, 1, 0, 1, 0, 0, 0),
             ('modern-310', 'previous-other', 2, 36, 1, 2, 0, 0, 1, 0, 0)`),
    point(311, "previous-winner", 2, 36),
    point(311, "previous-other", 1, 60),
  ]);
  const data = await readTournament(db, "311", null, now);
  expect(data?.standings).toMatchObject([
    { player: { name: "ほかの人" } },
    { player: { name: "前回の優勝者" }, previousWinner: true },
  ]);
  expect(data?.standings[0]).not.toHaveProperty("previousWinner");
});

test("最終順位は統合先の最上位を残し、退会と停止があっても順位を保つ", async () => {
  await db.batch([
    modern(303, -1000, { finalized: true }),
    ...person("final-viewer", "統合先の名前"),
    ...person("final-stopped", "停止した人"),
    db.prepare("INSERT INTO account_merges VALUES ('final-source', 'final-viewer', 0)"),
    db
      .prepare("INSERT INTO account_suspensions VALUES ('final-stopped', 'spam', ?, NULL, 'admin')")
      .bind(now),
    db.prepare("INSERT INTO deleted_accounts VALUES ('final-deleted', 0)"),
    finalResult(303, "final-viewer", 4, 1),
    finalResult(303, "final-source", 1, 4),
    finalResult(303, "final-deleted", 2, 3),
    finalResult(303, "final-stopped", 4, 2),
  ]);
  const data = await readTournament(db, "303", "final-source", now);
  expect(data).toMatchObject({
    people: 3,
    guest: true,
    champions: [{ player: { name: "統合先の名前" } }],
    standings: [
      { rank: 1, own: true, knockouts: 4, firsts: 1, rankSum: 4, player: { name: "統合先の名前" } },
      { rank: 2, own: false, player: { name: "退会したプレイヤー", deleted: true } },
      { rank: 4, own: false, player: { name: "停止した人" } },
    ],
  });
});

test("結果の行がない確定済みの大会には参加者も優勝者もいない", async () => {
  await modern(304, -1000, { finalized: true }).run();
  expect(await readTournament(db, "304", null, now)).toMatchObject({
    event: { status: "finished" },
    people: 0,
    standings: [],
    champions: [],
    guest: false,
  });
});
