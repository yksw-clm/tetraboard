import { exports } from "cloudflare:workers";
import { ratedQueueSettings, skillPolicy } from "@tetraboard/rating/public";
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
  expect(pairPlayers(rows, 2, 1).groups).toEqual([
    ["0", "3"],
    ["5", "6"],
  ]);
  expect(pairPlayers(players(0, 100), 2, 0).groups).toHaveLength(1);
});

test("2 人用は起点が 5 秒、10 秒待ったときに幅を広げる", () => {
  const rows = players(1000, 1300);
  expect(pairPlayers(rows, 2, 4999)).toEqual({ groups: [], widenAt: 5000, fillAt: null });
  expect(pairPlayers(rows, 2, 5000).widenAt).toBe(10000);
  expect(pairPlayers(players(0, 200), 2, 5000).groups).toHaveLength(1);
  expect(pairPlayers(rows, 2, 10000).groups).toHaveLength(1);
  expect(pairPlayers(players(0, 301), 2, 10000).widenAt).toBeNull();
});

test("4 人用は先頭を含む最小の差を選び、10 秒から幅を倍にする", () => {
  const rows = players(20, 27, 26, 25, 27);
  expect(pairPlayers(rows, 4, 9999)).toEqual({
    groups: [["1", "2", "3", "4"]],
    widenAt: 10000,
    fillAt: null,
  });
  expect(pairPlayers(rows, 4, 10000).groups).toEqual([["0", "1", "2", "3"]]);
  expect(pairPlayers(players(20, 24, 21, 21, 22), 4, 0).groups).toEqual([["0", "2", "3", "4"]]);
});

test.each([{ games: 9 }, { sigma: skillPolicy.beta + 0.1 }])(
  "先頭 16 人に不安定な人がいれば待ち順で組む %o",
  (change) => {
    const rows = players(0, 20, ...Array<number>(15).fill(21));
    Object.assign(rows[16]!, change);
    expect(pairPlayers(rows, 4, 0).groups[0]).toEqual(["1", "2", "3", "4"]);
    Object.assign(rows[15]!, change);
    expect(pairPlayers(rows, 4, 0).groups[0]).toEqual(["0", "1", "2", "3"]);
  },
);
