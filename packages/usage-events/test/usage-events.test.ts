import { afterEach, expect, test, vi } from "vitest";
import { usageDataPoint, usageGame, writeUsage, type UsageDataPoint } from "../src/index.ts";

afterEach(() => vi.restoreAllMocks());

test("終局は決まった列に置き、ほかの列は空文字か 0 にする", () => {
  expect(
    usageDataPoint({
      name: "match_ended",
      gameId: "reversi",
      seatCount: 2,
      humans: 1,
      cpus: 1,
      durationMs: 61_000.4,
      left: 0,
      dropped: 1,
      rated: false,
    }),
  ).toEqual({
    indexes: ["match_ended"],
    blobs: ["match_ended", "reversi", "", ""],
    doubles: [1, 1, 61_000, 0, 1, 2, 0, 0, 0],
  });
});

test("ログインは手段と結果を書き、数の列は 0 にする", () => {
  expect(usageDataPoint({ name: "login", provider: "google", result: "guest" })).toEqual({
    indexes: ["login"],
    blobs: ["login", "", "google", "guest"],
    doubles: [0, 0, 0, 0, 0, 0, 0, 0, 0],
  });
});

test("数でない値や負の値は 0 にする", () => {
  const point = usageDataPoint({
    name: "room_closed_unstarted",
    gameId: "shogi",
    seatCount: Number.NaN,
    durationMs: -5,
  });
  expect(point.doubles).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test("データセットがなければ何もしない", () => {
  expect(() => writeUsage(undefined, { name: "guest_created" })).not.toThrow();
});

test("書き込みの失敗は記録だけにして、呼んだ処理を止めない", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const dataset = {
    writeDataPoint(): void {
      throw new Error("write failed");
    },
  };
  expect(() => writeUsage(dataset, { name: "guest_created" })).not.toThrow();
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ event: "usage_event_failed", entry: "guest_created" }),
  );
});

test("書き込めたら 1 件だけ書く", () => {
  const points: UsageDataPoint[] = [];
  writeUsage({ writeDataPoint: (point) => points.push(point) }, { name: "guest_created" });
  expect(points).toEqual([
    {
      indexes: ["guest_created"],
      blobs: ["guest_created", "", "", ""],
      doubles: [0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
  ]);
});

test("訪問は画面の種類と端末とその日の初めてかを書く", () => {
  expect(
    usageDataPoint({
      name: "visit",
      screen: "practice",
      gameId: "shogi",
      device: "smartphone",
      firstToday: true,
    }),
  ).toEqual({
    indexes: ["visit"],
    blobs: ["visit", "shogi", "practice", "smartphone"],
    doubles: [0, 0, 0, 0, 0, 0, 1, 0, 0],
  });
});

test("練習対局は人間 1 人と CPU の数、強さ、終わり方を書く", () => {
  expect(
    usageDataPoint({
      name: "practice_ended",
      gameId: "four-reversi",
      level: "2",
      seatCount: 4,
      result: "abandoned",
      durationMs: 1500,
    }),
  ).toEqual({
    indexes: ["practice_ended"],
    blobs: ["practice_ended", "four-reversi", "2", "abandoned"],
    doubles: [1, 3, 1500, 0, 0, 4, 0, 0, 0],
  });
});

test("決まったゲームの ID だけを書き、ほかは空文字にする", () => {
  expect(usageGame("reversi")).toBe("reversi");
  expect(usageGame("chess")).toBe("");
  expect(usageGame("room-1234")).toBe("");
});

test("レート戦の取りやめは理由と戻した人数を書く", () => {
  expect(
    usageDataPoint({
      name: "rated_aborted",
      gameId: "four-shogi",
      reason: "deadline",
      returnees: 3,
    }),
  ).toEqual({
    indexes: ["rated_aborted"],
    blobs: ["rated_aborted", "four-shogi", "", "deadline"],
    doubles: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3],
  });
});
