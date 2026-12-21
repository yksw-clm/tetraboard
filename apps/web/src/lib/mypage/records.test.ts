import { expect, test } from "vitest";
import { endedDate, joinedMonth, rate, resultLabel } from "./records";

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

test("終局の年は日本時間で判定する", () => {
  const now = Date.UTC(2026, 11, 31, 15);
  expect(endedDate(now, now)).toBe("1月1日 00:00");
  expect(endedDate(now - 60_000, now)).toBe("2026年12月31日 23:59");
  expect(joinedMonth(now)).toBe("2027年1月から");
});
