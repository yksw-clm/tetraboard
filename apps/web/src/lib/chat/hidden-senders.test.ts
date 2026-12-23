import { afterEach, expect, test, vi } from "vitest";
import { readHiddenSenders, saveHiddenSenders } from "./hidden-senders.ts";

afterEach(() => vi.unstubAllGlobals());

test("隠した送り手はルームごとに保存し、壊れた値は空に戻す", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  saveHiddenSenders("room", ["player0000", "player0001"]);
  expect(readHiddenSenders("room")).toEqual(["player0000", "player0001"]);
  expect(readHiddenSenders("other")).toEqual([]);
  for (const invalid of ["[", "null", '"player0000"', '["player0000",1]']) {
    values.set("tetraboard:chat-hidden:room", invalid);
    expect(readHiddenSenders("room")).toEqual([]);
  }
});

test("保存を使えないときも読み書きで例外を出さない", () => {
  vi.stubGlobal("sessionStorage", {
    getItem: () => {
      throw new Error("使えない");
    },
    setItem: () => {
      throw new Error("使えない");
    },
  });
  expect(readHiddenSenders("room")).toEqual([]);
  expect(() => saveHiddenSenders("room", ["player0000"])).not.toThrow();
});
