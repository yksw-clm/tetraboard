import { expect, test } from "vitest";
import { DAY_MS, HANDLE_WINDOW_MS, newHandle, summarizeHandleChange } from "./handle-quota";

test("直近 30 日に 3 回使ったときは新しい順で 2 回目の 30 日後から変えられる", () => {
  const now = Date.UTC(2026, 11, 22);
  const claims = [
    { handle: "third", claimed_at: now - DAY_MS },
    { handle: "second", claimed_at: now - 2 * DAY_MS },
    { handle: "first", claimed_at: now - 3 * DAY_MS },
  ];
  const nextAt = now - 2 * DAY_MS + HANDLE_WINDOW_MS;

  expect(summarizeHandleChange(claims, "third", now)).toMatchObject({ windowUsed: 3, nextAt });
  expect(summarizeHandleChange(claims, "third", nextAt - 1)).toMatchObject({
    windowUsed: 2,
    nextAt,
  });
  expect(summarizeHandleChange(claims, "third", nextAt)).toMatchObject({
    windowUsed: 1,
    nextAt: null,
  });
});

test("入力をそろえて新しい ID だけを返す", () => {
  const change = { windowUsed: 1, totalUsed: 2, nextAt: null, pastHandles: ["previous"] };
  expect(newHandle(" @New_ID ", "current", change)).toBe("new_id");
  expect(newHandle("first", null, change)).toBe("first");
  for (const input of ["@CURRENT", "previous", "", "ab", "admin"]) {
    expect(newHandle(input, "current", change)).toBeNull();
  }
  expect(newHandle("new_id", "current", { ...change, nextAt: 1 })).toBeNull();
  expect(newHandle("new_id", "current", { ...change, totalUsed: 10 })).toBeNull();
});
