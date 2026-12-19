import { expect, test } from "vitest";
import { forbiddenReasons, type ForbiddenReason } from "../src/index.ts";
import { board, center, cross, overline, threeAndFour, twoFours, type Point } from "./helpers.ts";

const recursive = [
  ...cross,
  [5, 5],
  [5, 6],
  [3, 5],
  [4, 6],
  [9, 5],
  [9, 6],
  [8, 8],
  [10, 6],
] as const;
const extensions = (ys: readonly number[]): Point[] =>
  [5, 9].flatMap((x) => ys.map((y): Point => [x, y]));

const cases: ReadonlyArray<{
  name: string;
  stones: readonly Point[];
  white?: readonly Point[];
  origin?: typeof center;
  reasons: readonly ForbiddenReason[];
}> = [
  { name: "十字の三三", stones: cross, reasons: ["double_three"] },
  {
    name: "両端が開いた四は一つ",
    stones: [
      [5, 7],
      [6, 7],
      [8, 7],
    ],
    reasons: [],
  },
  {
    name: "同方向の異なる四は二つ",
    stones: [
      [4, 7],
      [6, 7],
      [8, 7],
      [10, 7],
    ],
    reasons: ["double_four"],
  },
  { name: "二方向の四四", stones: twoFours, reasons: ["double_four"] },
  { name: "長連", stones: overline, reasons: ["overline"] },
  {
    name: "別方向の五連を長連より優先",
    stones: [...overline, [7, 3], [7, 4], [7, 5], [7, 6]],
    reasons: [],
  },
  {
    name: "白に妨害される三を除く",
    stones: cross,
    white: [
      [5, 7],
      [9, 7],
    ],
    reasons: [],
  },
  {
    name: "盤端の三を除く",
    stones: [
      [0, 1],
      [0, 2],
      [1, 0],
      [2, 0],
    ],
    origin: { x: 0, y: 0 },
    reasons: [],
  },
  {
    name: "発展先が長連になる三を除く",
    stones: [...cross, ...extensions([2, 3, 4, 5, 6])],
    reasons: [],
  },
  { name: "発展先が四四になる三を除く", stones: [...cross, ...extensions([4, 5, 6])], reasons: [] },
  { name: "発展先が三三になる三を再帰で除く", stones: recursive, reasons: [] },
  {
    name: "三三と四四が同時に成立",
    stones: threeAndFour,
    reasons: ["double_four", "double_three"],
  },
];

test.each(cases)("$name", ({ stones, white, origin = center, reasons }) => {
  for (const black of [0, 1]) {
    const cells = board(stones, white, black);
    const before = [...cells];
    expect(forbiddenReasons(cells, origin, black)).toEqual(reasons);
    expect(cells).toEqual(before);
  }
});

test("見かけの三三を構成する発展手が実際に三三になる", () => {
  const cells = board([...recursive, [7, 7]]);
  for (const x of [5, 9]) expect(forbiddenReasons(cells, { x, y: 7 }, 0)).toContain("double_three");
});

test("黒以外の席の石はすべて相手石として数える", () => {
  const cells = board(cross);
  cells[7 * 15 + 5] = 2;
  cells[7 * 15 + 9] = 3;
  expect(forbiddenReasons(cells, center, 0)).toEqual([]);
});

test("盤外と石がある点には禁手の理由がない", () => {
  const cells = board(cross);
  expect(forbiddenReasons(cells, { x: 15, y: 6 }, 0)).toEqual([]);
  expect(forbiddenReasons(cells, { x: 6, y: 7 }, 0)).toEqual([]);
});
