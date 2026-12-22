import { expect, test } from "vitest";
import { endedDate, headlineRate, joinedMonth, rate, resultLabel, resultsFor } from "./records";

test("対局を分母に率を小数 3 桁で出す", () => {
  expect(rate(9, 2000)).toBe(".005");
  expect([rate(1, 3), rate(2, 3), rate(1, 1), rate(0, 3), rate(0, 0)]).toEqual([
    ".333",
    ".667",
    "1.000",
    ".000",
    "–",
  ]);
});

test("順位と勝敗を対局画面と同じ言葉で出す", () => {
  expect([resultLabel(2), resultLabel("win"), resultLabel("loss"), resultLabel("draw")]).toEqual([
    "2位",
    "勝ち",
    "負け",
    "引き分け",
  ]);
});

test("0 局の勝率はダッシュ、引き分けだけなら .000 と表示する", () => {
  expect(headlineRate(2, "singles", [])).toEqual({ label: "勝率", value: "–" });
  expect(headlineRate(2, "singles", [{ result: "draw", count: 2 }])).toEqual({
    label: "勝率",
    value: ".000",
  });
});

test("4 人の個人戦は順位順に並べ、行順に関係なく 1 位の件数を合計する", () => {
  const rows = [
    { result: 2, count: 3 },
    { result: 1, count: 1 },
    { result: 1, count: 2 },
  ];
  expect(resultsFor(4, "singles")).toEqual([1, 2, 3, 4]);
  expect(headlineRate(4, "singles", rows)).toEqual({ label: "1位率", value: ".500" });
  expect(headlineRate(4, "singles", rows.toReversed())).toEqual({
    label: "1位率",
    value: ".500",
  });
});

test.each([
  [4, "doubles"],
  [2, "singles"],
] as const)("%i 人の %s は引き分けを分母に含めて勝率を出す", (seats, mode) => {
  expect(resultsFor(seats, mode)).toEqual(["win", "draw", "loss"]);
  expect(
    headlineRate(seats, mode, [
      { result: "loss", count: 1 },
      { result: "draw", count: 2 },
      { result: "win", count: 1 },
    ]),
  ).toEqual({ label: "勝率", value: ".250" });
});

test("終局の年は日本時間で判定する", () => {
  const now = Date.UTC(2026, 11, 31, 15);
  expect(endedDate(now, now)).toBe("1月1日 00:00");
  expect(endedDate(now - 60_000, now)).toBe("2026年12月31日 23:59");
  expect(joinedMonth(now)).toBe("2027年1月から");
});
