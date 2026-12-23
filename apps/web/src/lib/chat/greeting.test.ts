import { afterEach, expect, test, vi } from "vitest";
import { readGreeting, saveGreeting, updateGreeting } from "./greeting.ts";

afterEach(() => vi.unstubAllGlobals());

test("あいさつは送信と対局の開始・終了で切り替わる", () => {
  const initial = { end: false, startSent: false };
  const sent = updateGreeting(initial, "greeting_start");
  expect(sent).toEqual({ end: false, startSent: true });
  expect(updateGreeting(sent, "started")).toEqual(sent);
  const finished = updateGreeting(sent, "finished");
  expect(finished).toEqual({ end: true, startSent: false });
  expect(updateGreeting(finished, "started")).toEqual(initial);
  expect(updateGreeting(finished, "greeting_end")).toEqual(initial);
});

test("ルームごとに保存し、壊れた値は初期値に戻す", () => {
  const values = new Map<string, string>();
  vi.stubGlobal("sessionStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
  });
  saveGreeting("room", { end: true, startSent: false });
  expect(readGreeting("room")).toEqual({ end: true, startSent: false });
  expect(readGreeting("other")).toEqual({ end: false, startSent: false });
  for (const invalid of ["{", "null", '{"end":true}', '{"end":1,"startSent":true}']) {
    values.set("tetraboard:chat-greeting:room", invalid);
    expect(readGreeting("room")).toEqual({ end: false, startSent: false });
  }
});
