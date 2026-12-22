import { expect, test } from "vitest";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { classifyEnding, longestWinStreak, parseStatsQuery, thinPoints } from "./detailed-stats.ts";

test.each([
  ["shogi", { reason: "checkmate" }, "checkmate"],
  ["shogi", { reason: "resigned" }, "resigned"],
  ["shogi", { reason: "timeout" }, "timeout"],
  ["shogi", { reason: "left" }, "left"],
  ["shogi", { reason: "disconnected" }, "left"],
  ["shogi", { reason: "repetition" }, "other"],
  ["reversi", { reason: "board_full" }, "stones"],
  ["reversi", { reason: "all_passed" }, "stones"],
  [
    "reversi",
    { reason: "last_player", eliminations: [{ seat: 0, reason: "resigned" }] },
    "resigned",
  ],
  ["reversi", { reason: "last_player" }, "unknown"],
  ["reversi", { reason: "last_player", eliminations: {} }, "other"],
  ["gomoku", { reason: "five" }, "five"],
  [
    "gomoku",
    { reason: "last_player", eliminations: [{ seat: 0, reason: "disconnected" }] },
    "left",
  ],
  ["gomoku", { reason: "last_player", eliminations: [] }, "unknown"],
  ["gomoku", { reason: "no_legal_moves" }, "other"],
  ["four-shogi", { eliminations: [{ seat: 1, reason: "checkmate" }] }, "checkmate"],
  ["four-shogi", { eliminations: [{ seat: 1, reason: "resigned" }] }, "resigned"],
  ["four-shogi", { eliminations: [{ seat: 1, reason: "no_legal_actions" }] }, "other"],
  ["four-shogi", { eliminations: [{ seat: 0, reason: "checkmate" }] }, null],
  ["four-reversi", { eliminations: [{ seat: 1, reason: "timeout" }] }, "timeout"],
  ["four-reversi", { eliminations: [{ seat: 0, reason: "timeout" }] }, null],
  ["four-gomoku", { seatReasons: ["five", "resigned"] }, "resigned"],
  ["four-gomoku", { seatReasons: ["five", "timeout"] }, "timeout"],
  ["four-gomoku", { seatReasons: ["five", "left"] }, "left"],
  ["four-gomoku", { seatReasons: ["five", "disconnected"] }, "left"],
  ["four-gomoku", { seatReasons: ["timeout", "five"] }, null],
] as const)("終局理由を分ける (%s, %j)", (gameId, detail, result) => {
  expect(classifyEnding(gameId, JSON.stringify(detail), 1)).toBe(result);
});

test("読めない終局理由は 2 人ならそのほか、4 人なら数えない", () => {
  for (const detail of ["{", "null", "[]", '{"eliminations":[null,{"seat":1}]}']) {
    expect(classifyEnding("shogi", detail, 1)).toBe("other");
    expect(classifyEnding("four-shogi", detail, 1)).toBeNull();
  }
});

test("両端と区間内の最高と最低を時刻順に残す", () => {
  const points = Array.from({ length: 1000 }, (_, at) => ({
    at,
    rating: at === 501 ? -100 : at === 503 ? 300 : at % 11,
  }));
  const small = points.slice(0, 400);
  expect(thinPoints(small, 400)).toBe(small);
  const thinned = thinPoints(points, 400);
  expect(thinned.length).toBeLessThanOrEqual(400);
  expect(thinned[0]).toBe(points[0]);
  expect(thinned.at(-1)).toBe(points.at(-1));
  expect(thinned).toContain(points[501]);
  expect(thinned).toContain(points[503]);
  expect(thinned.map(({ at }) => at)).toEqual(
    thinned.map(({ at }) => at).toSorted((a, b) => a - b),
  );
});

test("引き分け、敗戦、2 位以下で連勝が途切れる", () => {
  expect(longestWinStreak([])).toBe(0);
  expect(longestWinStreak(["win", "draw", "win", "win", "loss", "win"])).toBe(2);
  expect(longestWinStreak([2, 1, 1, 1, 3, 1])).toBe(3);
});

const parse = (query: string) =>
  parseStatsQuery(new URL(`https://example.com/?${query}`), lobbyGames);

test("未知の値を既定値に戻し、2 人ゲームはシングルスに固定する", () => {
  expect(parse("game=missing&mode=other&period=week")).toEqual({
    gameId: lobbyGames[0].id,
    mode: "singles",
    period: "all",
    now: expect.any(Number),
  });
  expect(parse("game=reversi&mode=doubles&period=year")).toMatchObject({
    gameId: "reversi",
    mode: "singles",
    period: "year",
  });
  expect(parse("game=four-shogi&mode=doubles&period=3m")).toMatchObject({
    gameId: "four-shogi",
    mode: "doubles",
    period: "3m",
  });
});
