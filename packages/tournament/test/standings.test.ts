import { expect, test } from "vitest";
import {
  compareTotals,
  rankPlayers,
  totals,
  tournamentStandings,
  winners,
  type PlayerTotals,
} from "../src/index.ts";

const normal = { knockouts: false };
const shogi = { knockouts: true };

function player(playerId: string, values: Partial<PlayerTotals> = {}): PlayerTotals {
  return {
    playerId,
    units: 36,
    games: 1,
    rankSum: 2,
    knockouts: 0,
    places: [0, 1, 0, 0],
    ...values,
  };
}

test("同着も局内の順位どおりに数え、複数局を合計して ID 順に返す", () => {
  expect(
    totals([
      { playerId: "a", rank: 1, units: 48, knockouts: 1 },
      { playerId: "B", rank: 1, units: 48, knockouts: 2 },
      { playerId: "a", rank: 4, units: 0, knockouts: 0 },
      { playerId: "a", rank: 1, units: 60, knockouts: 2 },
    ]),
  ).toEqual([
    { playerId: "B", games: 1, rankSum: 1, units: 48, knockouts: 2, places: [1, 0, 0, 0] },
    { playerId: "a", games: 3, rankSum: 6, units: 108, knockouts: 3, places: [2, 0, 0, 1] },
  ]);
});

test("点を優先し、四人将棋だけは平均順位より先に倒した数を比べる", () => {
  const rows = [
    player("甲", { units: 60, rankSum: 3 }),
    player("乙", { knockouts: 2 }),
    player("丙", { rankSum: 1 }),
  ];
  expect(rankPlayers(rows, shogi).map((row) => row.playerId)).toEqual(["甲", "乙", "丙"]);
  expect(rankPlayers(rows, normal).map((row) => row.playerId)).toEqual(["甲", "丙", "乙"]);
});

test("局数が違っても平均順位が同じなら同順位になる", () => {
  const rows = [
    player("a", { games: 3, rankSum: 6 }),
    player("b", { games: 2, rankSum: 4 }),
    player("c", { games: 2, rankSum: 3 }),
  ];
  expect(rankPlayers(rows, normal).map((row) => [row.playerId, row.rank])).toEqual([
    ["c", 1],
    ["a", 2],
    ["b", 2],
  ]);
});

test("局数が多く交差の積が 1 だけ違うときも平均順位を区別する", () => {
  const a = player("a", { games: 100_000_001, rankSum: 200_000_003 });
  const b = player("b", { games: 100_000_000, rankSum: 200_000_001 });
  expect(compareTotals(a, b, normal)).toBeLessThan(0);
});

test("同率優勝者は ID 順に全員を返し、次は 3 位、未対局者は最後で順位なし", () => {
  const rows = [
    { ...player("0", { games: 0, units: 0, rankSum: 0, places: [0, 0, 0, 0] }), name: "未対局" },
    { ...player("a"), name: "甲" },
    { ...player("B"), name: "乙" },
    { ...player("c", { units: 0 }), name: "丙" },
  ];
  const ranked = rankPlayers(rows, normal);
  expect(ranked.map((row) => [row.name, row.rank])).toEqual([
    ["乙", 1],
    ["甲", 1],
    ["丙", 3],
    ["未対局", null],
  ]);
  expect(winners(ranked).map((row) => row.name)).toEqual(["乙", "甲"]);
});

test("同じ ID の集計行は拒否する", () => {
  expect(() => rankPlayers([player("a"), player("a")], normal)).toThrow(RangeError);
});

test.each(["units", "games", "rankSum", "knockouts", "places"])(
  "集計値 %s の負数と小数は拒否する",
  (key) => {
    for (const value of [-1, 0.5]) {
      const row = player("a", { [key]: key === "places" ? [0, 0, 0, value] : value });
      expect(() => rankPlayers([row], normal)).toThrow(RangeError);
      expect(() => compareTotals(row, player("b"), normal)).toThrow(RangeError);
    }
  },
);

test("局内の順位や点、倒した数の誤りを合計前に拒否する", () => {
  const entry = { playerId: "a", rank: 1, units: 60, knockouts: 0 };
  for (const invalid of [{ rank: 5 }, { units: -1 }, { knockouts: 0.5 }]) {
    expect(() => totals([entry, { ...entry, ...invalid }])).toThrow(RangeError);
  }
});

test("対象の点だけを統合先ごとに足し、撃破がない局は 0 とする", () => {
  const rows = [
    { playerId: "a", rank: 1, units: 60, knockouts: null, excluded: 0 },
    { playerId: "a", rank: 2, units: 36, knockouts: 1, excluded: 0 },
    { playerId: "a", rank: 1, units: 60, knockouts: 3, excluded: 1 },
    { playerId: "b", rank: 1, units: 60, knockouts: 3, excluded: 1 },
  ];
  expect(tournamentStandings(rows, shogi)).toEqual([
    { playerId: "a", rank: 1, games: 2, rankSum: 3, units: 96, knockouts: 1, places: [1, 1, 0, 0] },
  ]);
  expect(tournamentStandings([], normal)).toEqual([]);
});
