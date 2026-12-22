import { expect, test } from "vitest";
import { advantageGraphLabel, advantageLabel, advantageSwings } from "./points";

test("石差を丸めて優勢な色を表示する", () => {
  expect([11.6, -5.1, 0, -0.2].map(advantageLabel)).toEqual(["黒 +12", "白 +5", "互角", "互角"]);
});

test("線の高さの差が大きいものから最大5件を手の順に表示する", () => {
  const points = [0, 10, -10, 9, -9, 8, -8, 0].map((score) => ({ score, exact: false }));
  expect(advantageSwings(points)).toEqual([
    { step: 2, change: -20 },
    { step: 3, change: 19 },
    { step: 4, change: -18 },
    { step: 5, change: 17 },
    { step: 6, change: -16 },
  ]);
});

test("互角の近くの10石差には印を付け、端での差や読み切りへの切り替えは除く", () => {
  const points = [
    { score: 56, exact: false },
    { score: 44, exact: false },
    { score: 0, exact: true },
    { score: 10, exact: true },
    null,
    { score: -10, exact: true },
  ];
  expect(advantageSwings(points)).toEqual([{ step: 3, change: 10 }]);
  expect(
    advantageSwings([
      { score: 0, exact: false },
      { score: 9, exact: false },
    ]),
  ).toEqual([]);
});

test("線の読み上げで計算済みの局面数と最後の表示できる値を伝える", () => {
  const point = { score: 11.6, exact: false };
  expect(advantageGraphLabel([], 3, false)).toBe("形勢の線。計算中 0 / 3 局面");
  expect(advantageGraphLabel([point], 3, false)).toBe(
    "形勢の線。計算中 1 / 3 局面。最後の値は黒 +12",
  );
  expect(advantageGraphLabel([point, null], 2, false)).toBe("形勢の線。2 局面。最後の値は黒 +12");
});
