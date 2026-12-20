import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import { advance } from "../src/cpu/position.ts";
import { reversi, type ReversiState } from "../src/index.ts";
import { readWork } from "../src/work.ts";
import { board, firstRow, started, withBoard } from "./helpers.ts";

const { choose, levels } = reversi.cpu!;
const viewOf = (state: ReversiState) => reversi.view(state, { kind: "seat", seat: 0 });
const midgame = withBoard(
  board([
    "........",
    "..WWWWW.",
    ".B.WBWB.",
    ".BBBWB..",
    ".WWBBBB.",
    ".WWBW.W.",
    "W..WWW..",
    "....W.B.",
  ]),
);
const passGame = withBoard(
  board([
    "BBWWWBB.",
    "WWWWWBBW",
    "WWBBWBBB",
    "WWWBBBBB",
    "WWBBWBBB",
    "WWWWBBWB",
    "WWWWWWBB",
    "..WWW.BB",
  ]),
);

test("選べるレベルは弱い順に 1、2、3", () => {
  expect(levels).toEqual([1, 2, 3]);
});

test.each([1, 2, 3] as const)("レベル %i は決定的に合法手を選ぶ", (level) => {
  const view = viewOf(passGame);
  const action = choose(view, 0, level, seededRandom(42));
  expect(view.legalMoves.map((move) => ({ type: "place", ...move }))).toContainEqual(action);
  expect(choose(view, 0, level, seededRandom(42))).toEqual(action);
});

test("レベル 1 は乱数で手を変える", () => {
  const view = viewOf(started());
  expect(choose(view, 0, 1, () => 0)).not.toEqual(choose(view, 0, 1, () => 0.999));
});

test("開始前、手番外、終局後、合法手なしでは手を返さない", () => {
  const initial = reversi.initialState(reversi.defaultSettings, 2);
  const game = started();
  const ended = reversi
    .forfeit(game, 0, "resigned", { now: 0, random: () => 0 })
    .reduce(reversi.apply, game);
  expect(choose(viewOf(initial), 0, 1, () => 0)).toBeNull();
  expect(choose(viewOf(game), 1, 1, () => 0)).toBeNull();
  expect(choose(viewOf(ended), 0, 1, () => 0)).toBeNull();
  expect(choose(viewOf(withBoard(firstRow("B......."))), 0, 1, () => 0)).toBeNull();
});

test.each([1, 2, 3] as const)("レベル %i は唯一の合法手を返す", (level) => {
  const view = viewOf(withBoard(firstRow("BW......")));
  expect(choose(view, 0, level, () => 0)).toEqual({ type: "place", x: 2, y: 0 });
  expect(readSearchProgress().shortcut).toBe("forced");
});

test.each([1, 2, 3] as const)("レベル %i は 1 手で決まる勝ちを選ぶ", (level) => {
  const view = viewOf(
    withBoard(
      board([
        "WWWWWWW.",
        "BBBWWWW.",
        "BBWBWBWB",
        "BBBWBBWB",
        "BBBBBBWB",
        "BBBBBBWB",
        "BBBBBBWB",
        "BBBBBBBB",
      ]),
    ),
  );
  expect(view.legalMoves).toHaveLength(2);
  expect(choose(view, 0, level, () => 0.999)).toEqual({ type: "place", x: 7, y: 1 });
  expect(readSearchProgress().shortcut).toBe("immediate_win");
});

test("相手が自動パスした後も自分に有利な手を読む", () => {
  const view = viewOf(passGame);
  const move = { x: 7, y: 0 };
  expect(
    advance(
      {
        board: view.board,
        turn: 0,
        moves: view.legalMoves,
        passed: false,
        emptyIndices: [7, 56, 57, 61],
      },
      move,
    ),
  ).toMatchObject({ turn: 0, passed: true });
  // H1 の後に黒が次の手を選ぶと石差 28。黒が不利な手を選ぶと石差 18。
  // ほかの初手の最大は石差 26 で、手番を交互とみなすと H1 を選べない。
  expect(chooseCpuAction(view, 0, 3, () => 0, 10_000)).toEqual({ type: "place", ...move });
  expect(readSearchProgress().endgame).toBe("complete");
});

test("最初の段は上限の外で評価し、次の段を打ち切ったら戻る", () => {
  const view = viewOf(midgame);
  const expected = choose(view, 0, 1, () => 0);
  const work = readWork();
  expect(chooseCpuAction(view, 0, 3, () => 0, work + 5)).toEqual(expected);
  expect(readSearchProgress().depth).toBe(1);
  expect(readWork()).toBeLessThanOrEqual(work + 5);
});

test("終局への探索を打ち切ったら深さ 6 の手を返す", () => {
  const view = viewOf(
    withBoard(
      board([
        "B.BWWW..",
        ".BBBBBBB",
        "WWWWWBBB",
        "WWBBBWBB",
        "WWWBWWBB",
        "WWBWBWBB",
        ".WW.BBBB",
        "BW.BBBBB",
      ]),
    ),
  );
  expect(chooseCpuAction(view, 0, 3, () => 0, 13_000)).toEqual({ type: "place", x: 0, y: 6 });
  expect(readSearchProgress()).toMatchObject({ depth: 6, endgame: "complete" });
  expect(chooseCpuAction(view, 0, 3, () => 0, 12_730)).toEqual({ type: "place", x: 2, y: 7 });
  expect(readSearchProgress()).toMatchObject({ depth: 6, endgame: "incomplete" });
});

test.each([
  ["初期局面", started(), 8_618],
  ["合法手の多い中盤", midgame, 44_862],
] as const)("%s の仕事の量を確かめる", (_, state, work) => {
  // 仕事の量が変わったら、CI の外で強さ、時間、到達率を再計測する。
  choose(viewOf(state), 0, 2, () => 0);
  expect(readSearchProgress().depth).toBe(3);
  expect(readWork()).toBe(work);
  viewOf(state);
  expect(readWork()).toBe(work);
});

test("レベル 3 は空き 14 マスの局面を固定の仕事量で終局まで読む", () => {
  const view = viewOf(
    withBoard(
      board([
        ".BWWB.W.",
        ".BBWBBBB",
        "BBBBB.B.",
        "BBWBBB..",
        "BBWWBB..",
        "BWBBBBB.",
        "BBWWWWWW",
        "B.BBBB..",
      ]),
    ),
  );
  expect(view.board.filter((cell) => cell === null)).toHaveLength(14);
  choose(view, 0, 3, () => 0);
  expect(readSearchProgress().endgame).toBe("complete");
  expect(readWork()).toBe(279_041);
});
