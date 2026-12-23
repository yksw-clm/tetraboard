import { exports } from "cloudflare:workers";
import { ratedOpenGames, ratedQueueSettings, skillPolicy } from "@tetraboard/rating/public";
import { expect, test } from "vitest";
import { findGame } from "../src/games.ts";
import { pairPlayers, type Candidate } from "../src/rated/pairing.ts";

test("6 ゲームのレート戦の設定と席数が規則に合う", () => {
  expect(Object.keys(ratedQueueSettings)).toHaveLength(6);
  for (const [id, { settings, seats }] of Object.entries(ratedQueueSettings)) {
    const game = findGame(id);
    expect(game?.parseSettings(settings)).toEqual(settings);
    expect(game?.seats.max).toBe(seats);
  }
});

test("レート戦を開いたゲームは、どれも CPU の段の表を持つ（ADR 0043 決定 13、0156 決定 1）", () => {
  expect(ratedOpenGames.filter((id) => !findGame(id)?.ratedCpu?.tiers.length)).toEqual([]);
});

test("開いているゲームがなければ券も接続も断る", async () => {
  const queue = exports.MatchQueue.getByName("rated");
  expect(
    await queue.issueTicket({
      accountId: "a",
      gameId: "reversi",
      rating: { rating: 1500, sigma: null, games: 0 },
    }),
  ).toEqual({ ok: false, error: { code: "rated_closed" } });
  expect(
    (
      await queue.fetch("https://example.com/ws/rated/reversi", {
        headers: { Upgrade: "websocket" },
      })
    ).status,
  ).toBe(404);
});

function pairHumans(rows: Candidate[], seats: 2 | 4, now: number) {
  return pairPlayers(rows, seats, now, [], 0);
}

function humans(...accountIds: string[]) {
  return { accountIds, cpuCount: 0 };
}

function players(...ratings: number[]): Candidate[] {
  return ratings.map((rating, i) => ({
    rating,
    account_id: String(i),
    joined_at: 0,
    disconnected_at: null,
    games: 10,
    sigma: skillPolicy.beta,
  }));
}

test("起点から近い順、同じ差は待ち順で組み、切れた人を飛ばす", () => {
  const rows = players(1500, 1500, 1600, 1510, 1490, 2000, 2001);
  Object.assign(rows[1]!, { disconnected_at: 1 });
  expect(pairHumans(rows, 2, 1).groups).toEqual([humans("0", "3"), humans("5", "6")]);
  expect(pairHumans(players(0, 100), 2, 0).groups).toHaveLength(1);
});

test("2 人用は起点が 5 秒、10 秒待ったときに幅を広げる", () => {
  const rows = players(1000, 1300);
  expect(pairHumans(rows, 2, 4999)).toEqual({ groups: [], widenAt: 5000, fillAt: null });
  expect(pairHumans(rows, 2, 5000).widenAt).toBe(10000);
  expect(pairHumans(players(0, 200), 2, 5000).groups).toHaveLength(1);
  expect(pairHumans(rows, 2, 10000).groups).toHaveLength(1);
  expect(pairHumans(players(0, 301), 2, 10000).widenAt).toBeNull();
});

test("4 人用は先頭を含む最小の差を選び、10 秒から幅を倍にする", () => {
  const rows = players(20, 27, 26, 25, 27);
  expect(pairHumans(rows, 4, 9999)).toEqual({
    groups: [humans("1", "2", "3", "4")],
    widenAt: 10000,
    fillAt: null,
  });
  expect(pairHumans(rows, 4, 10000).groups).toEqual([humans("0", "1", "2", "3")]);
  expect(pairHumans(players(20, 24, 21, 21, 22), 4, 0).groups).toEqual([
    humans("0", "2", "3", "4"),
  ]);
});

test.each([{ games: 9 }, { sigma: skillPolicy.beta + 0.1 }])(
  "先頭 16 人に不安定な人がいれば待ち順で組む %o",
  (change) => {
    const rows = players(0, 20, ...Array<number>(15).fill(21));
    Object.assign(rows[16]!, change);
    expect(pairHumans(rows, 4, 0).groups[0]).toEqual(humans("1", "2", "3", "4"));
    Object.assign(rows[15]!, change);
    expect(pairHumans(rows, 4, 0).groups[0]).toEqual(humans("0", "1", "2", "3"));
  },
);

const eloTiers = [
  { id: "high", rating: 1700 },
  { id: "low", rating: 1500 },
];
const skillTiers = [15, 20, 22, 25, 30, 35].map((rating) => ({ id: String(rating), rating }));

test("2 人用は補充の時刻まで待ち、同じ距離なら低い段を選ぶ", () => {
  const rows = players(1600, 2000, 1600);
  Object.assign(rows[1]!, { joined_at: 100 });
  Object.assign(rows[2]!, { disconnected_at: 1 });
  expect(pairPlayers(rows, 2, 14_999, eloTiers, 15_000)).toEqual({
    groups: [],
    widenAt: null,
    fillAt: 15_000,
  });
  expect(pairPlayers(rows, 2, 15_000, eloTiers, 15_000)).toEqual({
    groups: [{ accountIds: ["0"], cpuCount: 1, tierId: "low" }],
    widenAt: null,
    fillAt: 15_100,
  });
  expect(pairPlayers(rows, 2, 15_101, eloTiers, 15_000).groups).toEqual([
    { accountIds: ["0"], cpuCount: 1, tierId: "low" },
    { accountIds: ["1"], cpuCount: 1, tierId: "high" },
  ]);
});

test.each([
  [2, 15_000, eloTiers, [1600, 1601, 2000], ["0", "1"], "high"],
  [4, 20_000, skillTiers, [20, 21, 22, 23, 35], ["0", "1", "2", "3"], "35"],
] as const)(
  "人間どうしの %i 人の組を補充より先に作る",
  (seats, fill, tiers, ratings, ids, tierId) => {
    expect(pairPlayers(players(...ratings), seats, fill, tiers, fill).groups).toEqual([
      humans(...ids),
      { accountIds: [String(seats)], cpuCount: seats - 1, tierId },
    ]);
  },
);

test.each([
  [[31], [10], "30"],
  [[22, 28], [10, 10], "25"],
  [[21, 23], [4, 5], "22"],
  [[19, 21, 25], [10, 10, 10], "20"],
  [[15, 17, 22], [5, 6, 10], "15"],
  [[15, 16, 17], [3, 4, 0], "25"],
] as const)("4 人用の待ち時間と段を決める（レート %j、局数 %j）", (ratings, games, tierId) => {
  const rows = players(...ratings);
  for (const [i, row] of rows.entries()) row.games = games[i]!;
  expect(pairPlayers(rows, 4, 19_999, skillTiers, 20_000)).toEqual({
    groups: [],
    widenAt: null,
    fillAt: 20_000,
  });
  expect(pairPlayers(rows, 4, 20_000, skillTiers, 20_000)).toEqual({
    groups: [{ accountIds: rows.map((p) => p.account_id), cpuCount: 4 - rows.length, tierId }],
    widenAt: null,
    fillAt: null,
  });
});

test("全員が安定していれば先に入れた人も含めて 2β の幅を守る", () => {
  const rows = players(25, 19, 32, 26);
  for (const row of rows.slice(1)) row.joined_at = 1;
  expect(pairPlayers(rows, 4, 20_000, skillTiers, 20_000)).toEqual({
    groups: [{ accountIds: ["0", "1", "3"], cpuCount: 1, tierId: "25" }],
    widenAt: null,
    fillAt: 20_001,
  });
});

test.each([{ games: 9 }, { sigma: skillPolicy.beta + 0.1 }])(
  "4 人用の補充は不安定な人がいても 2β の幅の人だけを入れ、幅の外の人は自分の時刻に始まる %o",
  (change) => {
    const rows = players(25, 15, 26);
    for (const row of rows.slice(1)) row.joined_at = 1;
    Object.assign(rows[1]!, change);
    Object.assign(rows[2]!, { games: 0 });
    expect(pairPlayers(rows, 4, 20_000, skillTiers, 20_000)).toEqual({
      groups: [{ accountIds: ["0", "2"], cpuCount: 2, tierId: "25" }],
      widenAt: null,
      fillAt: 20_001,
    });
    expect(pairPlayers(rows, 4, 20_001, skillTiers, 20_000).groups).toEqual([
      { accountIds: ["0", "2"], cpuCount: 2, tierId: "25" },
      { accountIds: ["1"], cpuCount: 3, tierId: "15" },
    ]);
  },
);

test.each([2, 4] as const)("段の表がなければ %i 人用で補充しない", (seats) => {
  expect(pairPlayers(players(25), seats, 30_000, [], 20_000)).toEqual({
    groups: [],
    widenAt: null,
    fillAt: null,
  });
});
