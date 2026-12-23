import { expect, test } from "vitest";
import { matchPoints, type SeatResult } from "../src/index.ts";

function seats(ranks: number[]): SeatResult[] {
  return ranks.map((rank, seat) => ({ seat, rank, forfeit: null }));
}

test.each([
  [
    [1, 2, 3, 4],
    [60, 36, 24, 12],
  ],
  [
    [1, 1, 3, 4],
    [48, 48, 24, 12],
  ],
  [
    [1, 1, 1, 4],
    [40, 40, 40, 12],
  ],
  [
    [1, 1, 1, 1],
    [33, 33, 33, 33],
  ],
  [
    [1, 2, 2, 4],
    [60, 30, 30, 12],
  ],
  [
    [1, 2, 2, 2],
    [60, 24, 24, 24],
  ],
  [
    [1, 2, 3, 3],
    [60, 36, 18, 18],
  ],
  [
    [1, 1, 3, 3],
    [48, 48, 18, 18],
  ],
])("順位 %j で各席が受け取る単位数は %j", (ranks, expected) => {
  expect(matchPoints(seats(ranks)).map((row) => row.units)).toEqual(expected);
});

test("席番号や順位で並べ替えず入力順に返す", () => {
  expect(matchPoints(seats([2, 3, 1, 4]).toReversed())).toEqual([
    { seat: 3, rank: 4, units: 12 },
    { seat: 2, rank: 1, units: 60 },
    { seat: 1, rank: 3, units: 24 },
    { seat: 0, rank: 2, units: 36 },
  ]);
});

test.each(["resigned", "left", "timeout", "disconnected"] as const)(
  "4 位で抜けた場合は 0 点になる（%s）",
  (forfeit) => {
    const rows = seats([1, 2, 3, 4]);
    rows[3] = { seat: 3, rank: 4, forfeit };
    expect(matchPoints(rows)[3]?.units).toBe(0);
  },
);

test.each([
  [
    [1, 1, 3, 4],
    [48, 48, 24, 12],
  ],
  [
    [1, 2, 3, 3],
    [60, 36, 0, 18],
  ],
  [
    [1, 1, 1, 1],
    [33, 33, 0, 33],
  ],
])(
  "順位 %j で抜けた席は 4 位を含むときだけ 0 点になり、残りには配り直さない",
  (ranks, expected) => {
    const rows = seats(ranks);
    rows[2] = { ...rows[2]!, forfeit: "resigned" };
    expect(matchPoints(rows).map((row) => row.units)).toEqual(expected);
  },
);

test.each([
  [1, 2, 3],
  [1, 1, 2, 3],
  [0, 2, 3, 4],
  [1, 2, 3, 3.5],
])("席数や順位が誤っている場合は拒否する（例 %#）", (...ranks) => {
  expect(() => matchPoints(seats(ranks))).toThrow(RangeError);
});

test.each([1, -1, 4, 0.5])("重複または範囲外の席番号 %s を拒否する", (seat) => {
  const rows = seats([1, 2, 3, 4]);
  rows[0] = { seat, rank: 1, forfeit: null };
  expect(() => matchPoints(rows)).toThrow(RangeError);
});
