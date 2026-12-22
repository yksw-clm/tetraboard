import { expect, test } from "vitest";
import { advantageLabel, advantageSwings } from "./points";

test("石差を丸めて優勢な色を表示する", () => {
  expect([11.6, -5.1, 0, -0.2].map(advantageLabel)).toEqual(["黒 +12", "白 +5", "互角", "互角"]);
});

test("前の点との差が10石以上のうち、最大5件を手の順に表示する", () => {
  const points = [0, 10, -10, 9, -9, 8, -8, 0, null, 64, 54].map((score) =>
    score === null ? null : { score, exact: false },
  );
  expect(advantageSwings(points)).toEqual([
    { step: 2, change: -20 },
    { step: 3, change: 19 },
    { step: 4, change: -18 },
    { step: 5, change: 17 },
    { step: 6, change: -16 },
  ]);
  expect(advantageSwings(points.slice(7))).toEqual([{ step: 3, change: -10 }]);
});
