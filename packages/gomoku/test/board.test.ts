import { expect, test } from "vitest";
import { DIRECTIONS, runThrough, winningLines, type Cell } from "../src/index.ts";
import { board, center, overline, type Point } from "./helpers.ts";

const owns = (cell: Cell) => cell === 0;

test.each(DIRECTIONS)("盤端までの連を負の側から返す (%j)", (direction) => {
  const start = { x: 0, y: direction.y < 0 ? 14 : 0 };
  const line = Array.from({ length: 5 }, (_, i) => ({
    x: start.x + i * direction.x,
    y: start.y + i * direction.y,
  }));
  const origin = line[2]!;
  const stones = line.filter((square) => square !== origin).map(({ x, y }): Point => [x, y]);
  expect(runThrough(board(stones), origin, direction, owns)).toEqual(line);
});

test("相手の石で連が途切れる", () => {
  const cells = board(
    [
      [1, 0],
      [3, 0],
      [4, 0],
    ],
    [[2, 0]],
  );
  expect(runThrough(cells, { x: 4, y: 0 }, DIRECTIONS[0]!, owns)).toEqual([
    { x: 3, y: 0 },
    { x: 4, y: 0 },
  ]);
});

test("五連ちょうどと五連以上を区別し、方向順に返す", () => {
  const cells = board([...overline, [7, 3], [7, 4], [7, 5], [7, 6]]);
  const horizontal = [3, 4, 5, 6, 7, 8].map((x) => ({ x, y: 7 }));
  const vertical = [3, 4, 5, 6, 7].map((y) => ({ x: 7, y }));
  expect(winningLines(cells, center, owns, true)).toEqual([vertical]);
  expect(winningLines(cells, center, owns, false)).toEqual([horizontal, vertical]);
});
