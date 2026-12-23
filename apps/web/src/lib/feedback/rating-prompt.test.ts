import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { canShowRating, countMatch, markRatingShown, ratingPromptKey } from "./rating-prompt";

let raw: string | null;
beforeEach(() => {
  raw = null;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (key === ratingPromptKey ? raw : null),
    setItem: (key: string, value: string) => {
      if (key === ratingPromptKey) raw = value;
    },
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

test("3 局目から次に表示するまで待ち、表示したら繰り返さない", () => {
  countMatch();
  countMatch();
  expect(markRatingShown()).toBe(false);
  countMatch();
  expect(canShowRating()).toBe(true);
  countMatch();
  expect(markRatingShown()).toBe(true);
  expect(markRatingShown()).toBe(false);
  expect(canShowRating()).toBe(false);
});

test("保存された値が読めないときは表示しない", () => {
  for (const value of [
    "{",
    "null",
    { v: 2, count: 3, shown: false },
    { v: 1, count: 3.5, shown: false },
    { v: 1, count: 3, shown: 0 },
  ]) {
    raw = typeof value === "string" ? value : JSON.stringify(value);
    countMatch();
    expect(markRatingShown()).toBe(false);
  }
});

function fail() {
  throw new Error();
}

test("読み書きの例外があれば表示しない", () => {
  vi.stubGlobal("localStorage", { getItem: fail });
  countMatch();
  expect(markRatingShown()).toBe(false);
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ v: 1, count: 3, shown: false }),
    setItem: fail,
  });
  countMatch();
  expect(markRatingShown()).toBe(false);
});
