import { expect, test } from "vitest";
import { boardTime } from "./time";

test("同じ時刻を基準に、日本時間で相対時刻と日付を表示する", () => {
  const now = Date.parse("2026-12-23T01:00:00+09:00");
  expect(boardTime(now - 59_000, now)).toBe("たった今");
  expect(boardTime(now - 5 * 60_000, now)).toBe("5分前");
  expect(boardTime(Date.parse("2026-12-23T00:00:00+09:00"), now)).toBe("1時間前");
  expect(boardTime(Date.parse("2026-12-22T21:04:00+09:00"), now)).toBe("昨日 21:04");
  expect(boardTime(Date.parse("2026-12-18T00:00:00+09:00"), now)).toBe("12月18日");
  expect(boardTime(Date.parse("2025-12-18T00:00:00+09:00"), now)).toBe("2025年12月18日");
});
