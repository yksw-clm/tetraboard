import { expect, test } from "vitest";
import { countStones, legalMoves, placeStone } from "../src/board.ts";
import { board, started } from "./helpers.ts";

const active = [0, 1, 2, 3];

test("C4 に置くと赤石が返る", () => {
  const { board: cells } = started();
  const result = placeStone(cells, 0, { x: 2, y: 3 }, active);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(result.flipped).toEqual([{ x: 3, y: 3 }]);
  expect(result.board.slice(24, 32)).toEqual([null, null, 0, 0, 0, 3, null, null]);
  expect(cells[27]).toBe(2);
});

test("混ざった色を複数方向で同時に返す", () => {
  const cells = board([
    "RWB.....",
    "........",
    "........",
    "....RWK.",
    "...B....",
    "...K....",
    "........",
    "........",
  ]);
  const result = placeStone(cells, 0, { x: 3, y: 3 }, active);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  expect(result.flipped).toEqual([
    { x: 4, y: 3 },
    { x: 5, y: 3 },
    { x: 3, y: 4 },
  ]);
  expect(countStones(result.board)).toEqual([6, 1, 1, 1]);
});

test.each([
  [-1, 3, "out_of_bounds"],
  [3.5, 3, "out_of_bounds"],
  [8, 2, "out_of_bounds"],
  [3, 4, "occupied"],
  [0, 0, "no_capture"],
])("(%s, %s) への着手を %s で拒否する", (x, y, reason) => {
  expect(placeStone(started().board, 0, { x, y }, active)).toEqual({ ok: false, reason });
});

test("継続中の人の全滅手を除き、脱落後は同じ手を認める", () => {
  const cells = started().board.with(34, null);
  const target = { x: 2, y: 3 };
  expect(placeStone(cells, 0, target, active)).toEqual({ ok: false, reason: "eliminates_player" });
  expect(legalMoves(cells, 0, active)).not.toContainEqual(target);
  const result = placeStone(cells, 0, target, [0, 1, 3]);
  if (!result.ok) throw new Error(result.reason);
  expect(countStones(result.board)[2]).toBe(0);
  expect(legalMoves(cells, 0, [0, 1, 3])).toContainEqual(target);
});

test("一手で二人を全滅させる手を禁止する", () => {
  const cells = board([
    ".WRK....",
    "........",
    "........",
    "........",
    "........",
    "........",
    "........",
    ".......B",
  ]);
  const square = { x: 0, y: 0 };
  expect(placeStone(cells, 0, square, active)).toEqual({ ok: false, reason: "eliminates_player" });
  expect(placeStone(cells, 0, square, [0, 1, 3])).toEqual({
    ok: false,
    reason: "eliminates_player",
  });
  const result = placeStone(cells, 0, square, [0, 3]);
  if (!result.ok) throw new Error(result.reason);
  expect(countStones(result.board)).toEqual([4, 0, 0, 1]);
});
