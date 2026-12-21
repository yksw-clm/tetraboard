import { expect, test } from "vitest";
import { clockWarning } from "./clock";

const turn = { version: "a", seat: 0, remaining: 5000 };

test("5 秒を超えた状態から境目に入ったとき一度だけ鳴る", () => {
  const armed = clockWarning(undefined, { ...turn, remaining: 5001 }, true);
  expect(armed.duration).toBeUndefined();
  const warning = clockWarning(armed.state, turn, false);
  expect(warning.duration).toBe(5000);
  expect(clockWarning(warning.state, { ...turn, remaining: 4000 }, false).duration).toBeUndefined();
  expect(clockWarning(armed.state, { ...turn, remaining: 0 }, false).duration).toBeUndefined();
});

test("入室・再接続・表示復帰時にすでに 5 秒以下なら鳴らさない", () => {
  const first = clockWarning(undefined, turn, true);
  expect(first.duration).toBeUndefined();
  expect(clockWarning(first.state, turn, false).duration).toBeUndefined();
  const armed = clockWarning(undefined, { ...turn, remaining: 5001 }, true);
  expect(clockWarning(armed.state, turn, true)).toMatchObject({ stop: true, duration: undefined });
});

test("新しい手番なら最初から短くても鳴らし、前の音を止める", () => {
  const first = clockWarning(undefined, turn, true);
  for (const next of [
    { ...turn, version: "b" },
    { ...turn, seat: 1 },
  ]) {
    expect(clockWarning(first.state, next, false)).toMatchObject({ stop: true, duration: 5000 });
  }
  expect(clockWarning(first.state, undefined, false)).toEqual({ stop: true });
  expect(clockWarning(undefined, { ...turn, remaining: 1700 }, false).duration).toBe(1700);
});
