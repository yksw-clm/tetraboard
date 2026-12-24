import { env, withEnv } from "cloudflare:workers";
import { isRatedOpen, minRawForPublic } from "@tetraboard/rating/public";
import { afterEach, expect, test, vi } from "vitest";
import {
  rankingAboveStatement,
  rankingTopStatement,
  readRanking,
  readRatedStanding,
} from "./ranking.ts";
import { GET as getPlayers } from "../../../routes/api/players/+server";
import { GET as getPlayerRating } from "../../../routes/api/players/[id]/rating/+server";
import {
  ownRatingsStatement,
  ratingTrendStatement,
  readOwnRatings,
  readRatingTrend,
  readTournamentWins,
  tournamentWinsStatement,
} from "./reads.ts";

vi.mock("@tetraboard/rating/public", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tetraboard/rating/public")>();
  const openGames = ["shogi", "four-shogi"];
  return {
    ...actual,
    ratedOpenGames: openGames,
    isRatedOpen: vi.fn<typeof isRatedOpen>((id) => openGames.includes(id)),
  };
});

const db = env.DB;
const seededAccounts = new Set<string>();

afterEach(async () => {
  await db
    .prepare("DELETE FROM accounts WHERE id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify([...seededAccounts]))
    .run();
  seededAccounts.clear();
});

async function seedRatings(
  gameId: string,
  players: readonly [id: string, rating: number, games: number, member: boolean][],
) {
  for (const [id] of players) seededAccounts.add(id);
  const data = JSON.stringify(players);
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO accounts SELECT value ->> 0, 0 FROM json_each(?)").bind(data),
    db
      .prepare(`
      INSERT OR IGNORE INTO account_identities
      SELECT 'google', value ->> 0, value ->> 0, 0 FROM json_each(?) WHERE value ->> 3
    `)
      .bind(data),
    db
      .prepare(`
      INSERT INTO ratings
      SELECT value ->> 0, ?, value ->> 1, NULL, value ->> 2, 0 FROM json_each(?)
    `)
      .bind(gameId, data),
  ]);
}

function playerRating(id: string, game: string) {
  const url = new URL(`https://example.test/api/players/${id}/rating?game=${game}`);
  return getPlayerRating({ url, request: new Request(url), params: { id } } as Parameters<
    typeof getPlayerRating
  >[0]);
}

test("席のレート API は公開できる登録者のレートだけを換算し、認定中の局数も返す", async () => {
  await seedRatings("four-shogi", [
    ["card-placing", 25.6, 2, true],
    ["card-guest", 25.6, 6, false],
    ["card-stopped", 25.6, 6, true],
    ["card-expired", 25.6, 6, true],
    ["card-deleted", 25.6, 6, true],
    ["card-legacy", 25.6, 6, true],
  ]);
  await seedRatings("four-reversi", [["card-placing", 25.6, 2, true]]);
  await db.batch([
    db.prepare(`INSERT INTO account_suspensions VALUES
      ('card-stopped', 'spam', 0, NULL, 'admin'),
      ('card-expired', 'spam', 0, 1, 'admin')`),
    db.prepare("DELETE FROM accounts WHERE id = 'card-deleted'"),
    db.prepare("INSERT INTO deleted_accounts VALUES ('card-deleted', 0)"),
    db.prepare("INSERT INTO legacy_record_accounts VALUES ('card-legacy', '旧版のプレイヤー')"),
    db.prepare("INSERT INTO account_merges VALUES ('card-merged', 'card-placing', 0)"),
  ]);
  const PLAYERS_RATE_LIMITER = { limit: async () => ({ success: true }) };
  try {
    await withEnv({ ...env, PLAYERS_RATE_LIMITER }, async () => {
      const visible = await playerRating("card-placing", "four-shogi");
      expect(visible.status).toBe(200);
      expect(visible.headers.get("Cache-Control")).toBe("no-store");
      expect(await visible.json()).toEqual({ rating: 1530, games: 2 });
      expect(await (await playerRating("card-merged", "four-shogi")).json()).toEqual({
        rating: 1530,
        games: 2,
      });
      expect(await (await playerRating("card-expired", "four-shogi")).json()).toEqual({
        rating: 1530,
        games: 6,
      });
      for (const id of [
        "card-guest",
        "card-stopped",
        "card-deleted",
        "card-legacy",
        "card-unknown",
      ]) {
        expect(await (await playerRating(id, "four-shogi")).json()).toBeNull();
      }
      expect(await (await playerRating("card-placing", "four-reversi")).json()).toBeNull();
      expect(await (await playerRating("card-placing", "shogi")).json()).toBeNull();
    });
  } finally {
    await db.batch([
      db.prepare("DELETE FROM deleted_accounts WHERE account_id = 'card-deleted'"),
      db.prepare("DELETE FROM account_merges WHERE source_account_id = 'card-merged'"),
    ]);
  }
});

test("席のレート API とプロフィールの一覧は接続元の制限を共有する", async () => {
  const PLAYERS_RATE_LIMITER = {
    limit: vi
      .fn<(options: { key: string }) => Promise<{ success: boolean }>>()
      .mockResolvedValueOnce({ success: true })
      .mockResolvedValue({ success: false }),
  };
  await withEnv({ ...env, PLAYERS_RATE_LIMITER }, async () => {
    const url = new URL("https://example.test/api/players");
    const profiles = await getPlayers({ url, request: new Request(url) } as Parameters<
      typeof getPlayers
    >[0]);
    expect(profiles.status).toBe(200);
    const limited = await playerRating("card-placing", "four-shogi");
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("Retry-After")).toBe("60");
    expect(PLAYERS_RATE_LIMITER.limit.mock.calls).toEqual([
      [{ key: "players:unknown" }],
      [{ key: "players:unknown" }],
    ]);
  });
});

test("認定済みの登録者を上位 100 人まで読み、表の外でも本人の順位を返す", async () => {
  await seedRatings("shogi", [
    ...Array.from({ length: 99 }, (_, i): [string, number, number, boolean] => [
      `member-${String(i).padStart(2, "0")}`,
      1600 - i,
      5,
      true,
    ]),
    ["tie-a", 1599.4, 5, true],
    ["tie-b", 1599.4, 5, true],
    ["viewer", 1400, 5, true],
    ["placement", 2000, 4, true],
    ["guest", 2000, 5, false],
    ["deleted", 2000, 5, true],
  ]);
  await db.batch([
    db.prepare("DELETE FROM accounts WHERE id = 'deleted'"),
    db.prepare("INSERT INTO deleted_accounts VALUES ('deleted', 0)"),
    db.prepare(`
      INSERT INTO profiles (account_id, display_name, handle, updated_at)
      VALUES ('member-00', 'クローバー', 'clover', 0)
    `),
  ]);

  const { top, viewer } = await readRanking(db, "shogi", "viewer");
  expect(top).toHaveLength(100);
  expect(top[0]).toMatchObject({
    rank: 1,
    rating: 1600,
    accountId: "member-00",
    player: { name: "クローバー", handle: "clover", avatar: { kind: "preset" }, deleted: false },
  });
  expect(top.slice(1, 5).map(({ rank, accountId }) => [rank, accountId])).toEqual([
    [2, "tie-a"],
    [2, "tie-b"],
    [2, "member-01"],
    [5, "member-02"],
  ]);
  expect(viewer).toMatchObject({ rank: 102, rating: 1400, accountId: "viewer" });
  expect((await readRanking(db, "shogi", "placement")).viewer).toEqual({ placement: 4 });
  for (const id of ["guest", "deleted", "missing", null]) {
    expect((await readRanking(db, "shogi", id)).viewer).toBeNull();
  }
});

test.each([
  ["shogi", "elo", -1],
  ["four-shogi", "skill", -1],
  ["four-shogi", "skill", 1500],
] as const)("%s（%s）の本人の順位を公開レート %i の境目で数える", async (gameId, system, value) => {
  const cutoff = minRawForPublic(system, value + 1);
  const bits = new DataView(new ArrayBuffer(8));
  bits.setFloat64(0, cutoff);
  bits.setBigUint64(0, bits.getBigUint64(0) + (cutoff < 0 ? 1n : -1n));
  await seedRatings(gameId, [
    ["viewer", minRawForPublic(system, value), 5, true],
    ["tie", bits.getFloat64(0), 5, true],
    ["higher", cutoff, 5, true],
  ]);
  const { top, viewer } = await readRanking(db, gameId, "viewer");
  expect(top.map(({ rank, rating }) => [rank, rating || 0])).toEqual([
    [1, value + 1],
    [2, value],
    [2, value],
  ]);
  expect(viewer).toMatchObject({ rank: 2, rating: value });
});

test.each([
  ["shogi", "elo"],
  ["four-shogi", "skill"],
] as const)("保存された局の順位を %s の公開レートで数える", async (gameId, system) => {
  const raw = (value: number) => minRawForPublic(system, value);
  await seedRatings(gameId, [
    ["viewer", raw(1520), 7, true],
    ["opponent", raw(1490), 6, true],
    ["current-tie", raw(1510), 5, true],
    ["previous-tie", raw(1500), 5, true],
    ["between", raw(1515), 5, true],
    ["placing", raw(1600), 4, true],
    ["guest", raw(1600), 5, false],
    ["suspended", raw(1600), 5, true],
  ]);
  await db
    .prepare("INSERT INTO account_suspensions VALUES ('suspended', 'spam', 100, 200, 'admin')")
    .run();

  expect(await readRatedStanding(db, gameId, "viewer", 6, 199)).toEqual({ saved: false });
  await db.batch(
    (
      [
        ["viewer", 6, 1500, 1510],
        ["opponent", 6, 1505, 1490],
        ["current-tie", 5, 1600, 1510],
        ["placing", 4, 1600, 1600],
        ["guest", 5, 1600, 1600],
        ["suspended", 5, 1600, 1600],
      ] as const
    ).map(([accountId, games, before, after]) =>
      db
        .prepare("INSERT INTO rating_changes VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, 0)")
        .bind(`standing-${gameId}`, accountId, gameId, games, raw(before), raw(after)),
    ),
  );
  expect(await readRatedStanding(db, gameId, "viewer", 6, 199)).toEqual({
    saved: true,
    rank: 2,
    beforeRank: 3,
  });
  expect(await readRatedStanding(db, gameId, "current-tie", 5, 199)).toEqual({
    saved: true,
    rank: 3,
    beforeRank: null,
  });
  for (const [accountId, games] of [
    ["placing", 4],
    ["guest", 5],
    ["suspended", 5],
  ] as const) {
    expect(await readRatedStanding(db, gameId, accountId, games, 199)).toEqual({
      saved: true,
      rank: null,
      beforeRank: null,
    });
  }
  expect(await readRatedStanding(db, gameId, "between", 5, 199)).toEqual({ saved: false });
  await db
    .prepare("DELETE FROM rating_changes WHERE match_id = ?")
    .bind(`standing-${gameId}`)
    .run();
});

test("レートと履歴は開いたゲームだけを読み、履歴はゲームごとに最近の 30 局を古い順で返す", async () => {
  await seedRatings("shogi", [["viewer", 1534.1, 34, true]]);
  await seedRatings("four-shogi", [["viewer", 26, 1, true]]);
  await seedRatings("reversi", [["viewer", 1200, 0, true]]);
  await db
    .prepare(`
    WITH RECURSIVE games(n) AS (VALUES (1) UNION ALL SELECT n + 1 FROM games WHERE n < 34)
    INSERT INTO rating_changes
    SELECT 'match-' || n, 'viewer', 'shogi', n, 1500, 1500 + n, NULL, NULL, 0 FROM games
    UNION ALL SELECT 'four-match', 'viewer', 'four-shogi', 1, 25, 26, NULL, NULL, 0
    UNION ALL SELECT 'closed-match', 'viewer', 'reversi', 1, 1200, 1200, NULL, NULL, 0
  `)
    .run();
  const [own, trend] = await db.batch([
    ownRatingsStatement(db, "viewer"),
    ratingTrendStatement(db, "viewer"),
  ]);
  expect(readOwnRatings(own!.results)).toEqual([
    { gameId: "four-shogi", rating: 1550, games: 1 },
    { gameId: "shogi", rating: 1534, games: 34 },
  ]);
  expect(readRatingTrend(trend!.results)).toEqual([
    { gameId: "four-shogi", rating: 1550, games: 1 },
    ...Array.from({ length: 30 }, (_, i) => ({ gameId: "shogi", rating: 1505 + i, games: 5 + i })),
  ]);
  expect(await readRanking(db, "reversi", "viewer")).toEqual({ top: [], viewer: null });
});

test("大会優勝は、レート戦を閉じているゲームでもゲームごとに数える", async () => {
  await db.batch([
    db.prepare("INSERT INTO accounts VALUES ('viewer', 0), ('other', 0)"),
    db.prepare(`
      INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES
        ('one', '大会', 'four-shogi', NULL, NULL, 0),
        ('two', '大会', 'four-shogi', NULL, NULL, 0),
        ('three', '大会', 'four-gomoku', NULL, NULL, 0),
        ('four', '大会', 'four-reversi', NULL, NULL, 0)
    `),
    db.prepare(`
      INSERT INTO legacy_tournament_results VALUES
        ('one', 'viewer', 1, 12, 1), ('two', 'viewer', 1, 12, 1),
        ('three', 'viewer', 1, 12, 1), ('four', 'viewer', 2, 0, 1),
        ('four', 'other', 1, 12, 1)
    `),
  ]);
  expect(readTournamentWins((await tournamentWinsStatement(db, "viewer").all()).results)).toEqual([
    { gameId: "four-gomoku", wins: 1 },
    { gameId: "four-shogi", wins: 2 },
  ]);
});

test("大会優勝は、新版の確定した大会の 1 位（同率も）を旧版の回数に足し、統合元の行も数える", async () => {
  await db.batch([
    db.prepare(
      "INSERT INTO accounts VALUES ('wins-viewer', 0), ('wins-guest', 0), ('wins-other', 0)",
    ),
    db.prepare("INSERT INTO account_merges VALUES ('wins-guest', 'wins-viewer', 0)"),
    db.prepare(`
      INSERT INTO legacy_tournaments (id, name, game_id, starts_at, ends_at, finalized_at) VALUES
        ('wins-old', '大会', 'four-shogi', NULL, NULL, 0)
    `),
    db.prepare(
      "INSERT INTO legacy_tournament_results VALUES ('wins-old', 'wins-viewer', 1, 12, 1)",
    ),
    db.prepare(`
      INSERT INTO tournaments
        (id, number, game_id, kind, starts_at, ends_at, settings, finalized_at, created_at)
      VALUES
        ('tie', 901, 'four-shogi', 'special', 1, 2, '{}', 3, 0),
        ('merged', 902, 'four-shogi', 'special', 2, 3, '{}', 4, 0),
        ('second', 903, 'four-shogi', 'special', 3, 4, '{}', 5, 0),
        ('guest-win', 904, 'four-reversi', 'special', 4, 5, '{}', 6, 0)
    `),
    db.prepare(`
      INSERT INTO tournament_results
        (tournament_id, account_id, rank, units, games, rank_sum, knockouts,
         firsts, seconds, thirds, fourths)
      VALUES
        ('tie', 'wins-viewer', 1, 60, 1, 1, 0, 1, 0, 0, 0),
        ('tie', 'wins-other', 1, 60, 1, 1, 0, 1, 0, 0, 0),
        ('merged', 'wins-viewer', 1, 60, 1, 1, 0, 1, 0, 0, 0),
        ('merged', 'wins-guest', 1, 60, 1, 1, 0, 1, 0, 0, 0),
        ('second', 'wins-viewer', 2, 36, 1, 2, 0, 0, 1, 0, 0),
        ('guest-win', 'wins-guest', 1, 60, 1, 1, NULL, 1, 0, 0, 0)
    `),
  ]);
  expect(
    readTournamentWins((await tournamentWinsStatement(db, "wins-viewer").all()).results),
  ).toEqual([
    { gameId: "four-reversi", wins: 1 },
    { gameId: "four-shogi", wins: 3 },
  ]);
  expect(
    readTournamentWins((await tournamentWinsStatement(db, "wins-other").all()).results),
  ).toEqual([{ gameId: "four-shogi", wins: 1 }]);
});

test("レート戦を開いたゲームが一つもなくても、一覧と履歴の文を batch に入れられる", async () => {
  await seedRatings("shogi", [["closed-viewer", 1500, 5, true]]);
  vi.mocked(isRatedOpen).mockReturnValue(false);
  try {
    const [own, trend] = await db.batch([
      ownRatingsStatement(db, "closed-viewer"),
      ratingTrendStatement(db, "closed-viewer"),
    ]);
    expect(readOwnRatings(own!.results)).toEqual([]);
    expect(readRatingTrend(trend!.results)).toEqual([]);
    expect(await readRanking(db, "shogi", "closed-viewer")).toEqual({ top: [], viewer: null });
  } finally {
    vi.mocked(isRatedOpen).mockReset();
  }
});

test.each([
  [rankingTopStatement, "shogi", "ratings_certified"],
  [tournamentWinsStatement, "viewer", "legacy_tournament_results_account"],
  [tournamentWinsStatement, "viewer", "tournament_results_account"],
] as const)("%s は %s の読み取りに追加した索引を使う", async (statement, key, index) => {
  const explain = {
    prepare: (sql: string) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`),
  } as D1Database;
  const { results } = await statement(explain, key).all<{ detail: string }>();
  expect(results.map(({ detail }) => detail).join("\n")).toContain(`USING INDEX ${index}`);
});

test.each(["elo", "skill"] as const)(
  "本人より上を数える文（%s）は、認定済みの索引をレートの範囲で読む",
  async (system) => {
    const { results } = await rankingAboveStatement(
      { prepare: (sql: string) => db.prepare(`EXPLAIN QUERY PLAN ${sql}`) } as D1Database,
      system === "elo" ? "shogi" : "four-shogi",
      "viewer",
      system,
    ).all<{ detail: string }>();
    // 境目で絞らずに全件を読む形に落ちると、人数が増えるまで気付きにくい。
    expect(results.map(({ detail }) => detail).join("\n")).toContain(
      "USING INDEX ratings_certified (game_id=? AND rating>?)",
    );
  },
);

test("上位の文は、件数を渡すとその人数だけ読む", async () => {
  await seedRatings("shogi", [
    ["first", 1700, 5, true],
    ["second", 1600, 5, true],
  ]);
  const { results } = await rankingTopStatement(db, "shogi", 1).all<{ source_id: string }>();
  expect(results.map(({ source_id }) => source_id)).toEqual(["first"]);
});

test("利用停止中はランキングと本人の順位から外れ、期限に戻る", async () => {
  await seedRatings("shogi", [
    ["suspended", 1600, 5, true],
    ["suspended-placement", 1550, 4, true],
    ["ranked-viewer", 1500, 5, true],
  ]);
  await db
    .prepare(`INSERT INTO account_suspensions VALUES
    ('suspended', 'spam', 100, 200, 'admin'),
    ('suspended-placement', 'spam', 100, NULL, 'admin')`)
    .run();
  const before = await readRanking(db, "shogi", "ranked-viewer", 199);
  expect(before.top.map(({ accountId }) => accountId)).toEqual(["ranked-viewer"]);
  expect(before.viewer).toMatchObject({ rank: 1 });
  for (const id of ["suspended", "suspended-placement"]) {
    expect((await readRanking(db, "shogi", id, 199)).viewer).toBeNull();
  }
  const after = await readRanking(db, "shogi", "suspended", 200);
  expect(after.top.map(({ accountId }) => accountId)).toEqual(["suspended", "ranked-viewer"]);
  expect(after.viewer).toMatchObject({ rank: 1 });
});
