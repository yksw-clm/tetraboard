import { expect, test } from "vitest";
import { clockText } from "./time-control.ts";

test.each([
  [{ mainMs: 0, byoyomiMs: 30_000 }, "一手 30秒"],
  [{ mainMs: 300_000, byoyomiMs: 0 }, "5分・切れ負け"],
  [{ mainMs: 600_000, byoyomiMs: 30_000 }, "10分＋秒読み30秒"],
])("時計 %j の表示は %s", (timeControl, label) => {
  expect(clockText(timeControl)).toBe(label);
});
