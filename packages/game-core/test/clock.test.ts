import { describe, expect, test } from "vitest";
import {
  clockDeadline,
  createClock,
  isTimeUp,
  parseTimeControl,
  passTurn,
  stopClock,
} from "../src/index.ts";

const MINUTE = 60_000;

describe("時間の決まりの確認", () => {
  test("持ち時間と秒読みを受け付ける", () => {
    expect(parseTimeControl({ mainMs: 5 * MINUTE, byoyomiMs: 30_000 })).toEqual({
      mainMs: 5 * MINUTE,
      byoyomiMs: 30_000,
    });
    expect(parseTimeControl({ mainMs: 0, byoyomiMs: 30_000 })).not.toBeNull();
    expect(parseTimeControl({ mainMs: 5 * MINUTE, byoyomiMs: 0 })).not.toBeNull();
  });

  test.each([
    ["両方 0", { mainMs: 0, byoyomiMs: 0 }],
    ["負の値", { mainMs: -1, byoyomiMs: 30_000 }],
    ["小数", { mainMs: 1.5, byoyomiMs: 30_000 }],
    ["1 日を超える", { mainMs: 24 * 60 * MINUTE + 1, byoyomiMs: 0 }],
    ["文字列", { mainMs: "300000", byoyomiMs: 0 }],
    ["欠けている", { mainMs: 300_000 }],
    ["null", null],
  ])("%s は断る", (_name, input) => {
    expect(parseTimeControl(input)).toBeNull();
  });
});

describe("時計", () => {
  const timeControl = { mainMs: 5 * MINUTE, byoyomiMs: 30_000 };

  test("作った時計は止まっていて、全員が同じ持ち時間を持つ", () => {
    const clock = createClock(timeControl, 2);
    expect(clock.remainingMs).toEqual([5 * MINUTE, 5 * MINUTE]);
    expect(clockDeadline(clock)).toBeNull();
  });

  test("期限は、手番の開始 + 残りの持ち時間 + 秒読み", () => {
    const clock = passTurn(createClock(timeControl, 2), 0, 1_000);
    expect(clockDeadline(clock)).toBe(1_000 + 5 * MINUTE + 30_000);
  });

  test("手番を渡すと、使った時間を前の席から引く", () => {
    let clock = passTurn(createClock(timeControl, 2), 0, 0);
    clock = passTurn(clock, 1, 20_000);
    expect(clock.remainingMs).toEqual([5 * MINUTE - 20_000, 5 * MINUTE]);
    expect(clock.running).toEqual({ seat: 1, since: 20_000 });
  });

  test("持ち時間は 0 未満にならず、秒読みの分だけ使える", () => {
    let clock = passTurn(createClock({ mainMs: 10_000, byoyomiMs: 30_000 }, 2), 0, 0);
    clock = passTurn(clock, 1, 25_000);
    expect(clock.remainingMs[0]).toBe(0);
    clock = passTurn(clock, 0, 26_000);
    expect(clockDeadline(clock)).toBe(26_000 + 30_000);
  });

  test("同じ席に手番が戻ったら、秒読みを数え直す", () => {
    let clock = passTurn(createClock({ mainMs: 0, byoyomiMs: 30_000 }, 2), 0, 0);
    clock = passTurn(clock, 0, 20_000);
    expect(clockDeadline(clock)).toBe(20_000 + 30_000);
  });

  test("期限ちょうどで切れとする", () => {
    const clock = passTurn(createClock({ mainMs: 0, byoyomiMs: 30_000 }, 2), 0, 0);
    expect(isTimeUp(clock, 29_999)).toBe(false);
    expect(isTimeUp(clock, 30_000)).toBe(true);
  });

  test("止めると使った時間を引き、期限がなくなる", () => {
    const clock = stopClock(passTurn(createClock(timeControl, 2), 1, 0), 7_000);
    expect(clock.remainingMs).toEqual([5 * MINUTE, 5 * MINUTE - 7_000]);
    expect(clockDeadline(clock)).toBeNull();
    expect(isTimeUp(clock, Number.MAX_SAFE_INTEGER)).toBe(false);
  });
});
