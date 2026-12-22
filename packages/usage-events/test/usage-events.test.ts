import { afterEach, expect, test, vi } from "vitest";
import { usageDataPoint, writeUsage, type UsageDataPoint } from "../src/index.ts";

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
    }),
  ).toEqual({
    indexes: ["match_ended"],
    blobs: ["match_ended", "reversi", "", ""],
    doubles: [1, 1, 61_000, 0, 1, 2, 0, 0],
  });
});

test("ログインは手段と結果を書き、数の列は 0 にする", () => {
  expect(usageDataPoint({ name: "login", provider: "google", result: "guest" })).toEqual({
    indexes: ["login"],
    blobs: ["login", "", "google", "guest"],
    doubles: [0, 0, 0, 0, 0, 0, 0, 0],
  });
});

test("数でない値や負の値は 0 にする", () => {
  const point = usageDataPoint({
    name: "room_closed_unstarted",
    gameId: "shogi",
    seatCount: Number.NaN,
    durationMs: -5,
  });
  expect(point.doubles).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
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
      doubles: [0, 0, 0, 0, 0, 0, 0, 0],
    },
  ]);
});
