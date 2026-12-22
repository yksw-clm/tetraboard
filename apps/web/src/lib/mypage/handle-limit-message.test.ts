import { expect, test } from "vitest";
import { newHandleMessage, remainingHandleMessage } from "./handle-limit-message";

test("新しい ID の利用回数と前の ID の扱いを伝える", () => {
  const change = { windowUsed: 1, totalUsed: 7, nextAt: null, pastHandles: [] };
  const beginning =
    "@fresh は新しい ID です。新しい ID に変えられるのは 30 日に 2 回まで、全部で 10 回までです。この 30 日で 2 回目、全部で 8 回目になります。";
  expect(newHandleMessage("fresh", "current", change)).toBe(
    beginning + "前の ID はほかの人には使えないまま残り、あなたはいつでも戻せます。",
  );
  expect(newHandleMessage("fresh", null, change)).toBe(
    beginning + "一度使った ID は、ほかの人には使えなくなります。",
  );
});

test("全部で残り 1〜3 回のときだけ残り回数を伝える", () => {
  expect([6, 7, 8, 9, 10].map(remainingHandleMessage)).toEqual([
    null,
    "新しい ID に変えられるのは、全部であと 3 回です。",
    "新しい ID に変えられるのは、全部であと 2 回です。",
    "新しい ID に変えられるのは、全部であと 1 回です。",
    null,
  ]);
});
