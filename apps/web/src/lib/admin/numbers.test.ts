import { expect, test } from "vitest";
import { axisMax, lineRuns } from "./numbers";

test("値のない週で線を切り、途中の今週への線は分ける", () => {
  expect(lineRuns([null, null, 3, 4, null, 5, 6, 7], true)).toEqual({
    full: [
      [2, 3],
      [5, 6],
    ],
    partial: [6, 7],
  });
  // 先週の値がなければ、今週へつなぐ線は引かない。
  expect(lineRuns([1, 2, null, 4], true)).toEqual({ full: [[0, 1]], partial: null });
  expect(lineRuns([1, 2, 3], false)).toEqual({ full: [[0, 1, 2]], partial: null });
});

test("縦の軸は 0 から、最大値を上の桁で切り上げた値まで", () => {
  expect(axisMax([null, 0, 0], false)).toBe(1);
  expect(axisMax([3, 7], false)).toBe(7);
  expect(axisMax([120, 341, null], false)).toBe(400);
  expect(axisMax([0.2, null], true)).toBe(1);
});
