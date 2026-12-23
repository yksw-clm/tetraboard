import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSnapshotPacer } from "./snapshot-pacer.ts";

const playing = (version: string, pendingSeats = [1]) => ({
  status: "playing" as const,
  version,
  pendingSeats,
  yourSeat: 0,
});

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("続けて届いた手は 300 ms 空けて出し、受信時の offset を使う", () => {
  const show = vi.fn<(snapshot: ReturnType<typeof playing>, offset: number) => void>();
  const pacer = createSnapshotPacer(show);
  pacer.push(playing("1"), 10);
  vi.advanceTimersByTime(100);
  pacer.push(playing("2"), 20);
  vi.advanceTimersByTime(199);
  expect(show.mock.calls).toEqual([[playing("1"), 10]]);
  vi.advanceTimersByTime(1);
  expect(show.mock.calls).toEqual([
    [playing("1"), 10],
    [playing("2"), 20],
  ]);
});

test("自分の手とつなぎ直しはすぐ出し、切断前の保留を消す", () => {
  const show = vi.fn<(snapshot: ReturnType<typeof playing>, offset: number) => void>();
  const pacer = createSnapshotPacer(show);
  pacer.push(playing("1", [0]), 0);
  pacer.push(playing("2"), 0);
  expect(show.mock.calls).toEqual([
    [playing("1", [0]), 0],
    [playing("2"), 0],
  ]);
  pacer.push(playing("3"), 0);
  pacer.reset();
  pacer.push(playing("4"), 0);
  vi.advanceTimersByTime(300);
  expect(show.mock.calls.slice(2)).toEqual([[playing("4"), 0]]);
});

test("3 手目が来たら保留を出し、3 手目は 300 ms 以内に出す", () => {
  const show = vi.fn<(snapshot: ReturnType<typeof playing>, offset: number) => void>();
  const pacer = createSnapshotPacer(show);
  pacer.push(playing("1"), 0);
  pacer.push(playing("2"), 0);
  vi.advanceTimersByTime(10);
  pacer.push(playing("3"), 0);
  expect(show.mock.calls).toEqual([
    [playing("1"), 0],
    [playing("2"), 0],
  ]);
  vi.advanceTimersByTime(299);
  expect(show).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(1);
  expect(show).toHaveBeenLastCalledWith(playing("3"), 0);
});
