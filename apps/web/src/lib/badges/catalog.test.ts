import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { badgeCounts, badgeDefs, badgeProgress, badgeTier, type BadgeData } from "./catalog.ts";

test.each([
  [4, 0],
  [5, 1],
  [19, 1],
  [20, 2],
  [100, 3],
  [1500, 3],
])("対局数 %i 局の段は %i", (count, tier) => {
  const [games] = badgeDefs("four-shogi");
  expect(games?.kind).toBe("games");
  expect(badgeTier(games!.thresholds, count)).toBe(tier);
});

test("シングルスの局を数え、4 人では 1 位、2 人では勝ちを数える", () => {
  const data: BadgeData = {
    standings: [
      { gameId: "four-shogi", mode: "singles", result: 1, count: 2 },
      { gameId: "four-shogi", mode: "singles", result: 2, count: 61 },
      { gameId: "four-shogi", mode: "doubles", result: "win", count: 100 },
      { gameId: "shogi", mode: "singles", result: "win", count: 6 },
      { gameId: "shogi", mode: "singles", result: "loss", count: 10 },
      { gameId: "shogi", mode: "singles", result: "draw", count: 3 },
    ],
    knockouts: [{ gameId: "four-shogi", games: 63, knockouts: 9, perfect: 2 }],
    tournaments: [
      { gameId: "four-shogi", count: 5 },
      { gameId: "four-reversi", count: 1 },
    ],
  };
  expect(badgeCounts("four-shogi", data)).toEqual({
    games: 63,
    wins: 2,
    knockouts: 9,
    perfect: 2,
    tournaments: 5,
  });
  expect(badgeCounts("shogi", data)).toEqual({
    games: 19,
    wins: 6,
    knockouts: 0,
    perfect: 0,
    tournaments: 0,
  });
  expect(badgeProgress("four-shogi", data).at(-1)).toMatchObject({
    def: { kind: "tournaments" },
    count: 5,
    tier: 2,
    next: 20,
  });
  expect(badgeProgress("four-reversi", data).at(-1)).toMatchObject({
    def: { kind: "tournaments" },
    count: 1,
    tier: 1,
    next: 5,
  });
  const [games] = badgeProgress("four-shogi", data);
  expect(games).toMatchObject({ def: { kind: "games" }, count: 63, tier: 2, next: 100 });
});

test("撃破数と完全優勝は四人将棋、大会参加は四人将棋と四人リバーシに出る", () => {
  for (const game of lobbyGames) {
    expect(badgeDefs(game.id).map(({ kind }) => kind)).toEqual([
      "games",
      "wins",
      ...(game.id === "four-shogi" ? ["knockouts", "perfect"] : []),
      ...(game.id === "four-shogi" || game.id === "four-reversi" ? ["tournaments"] : []),
    ]);
  }
});
