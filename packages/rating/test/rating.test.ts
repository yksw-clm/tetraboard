import { expect, test } from "vitest";
import {
  eloExpected,
  isPlacement,
  publicEloRating,
  publicSkillRating,
  rateElo,
  rateSkill,
  type EloEntrant,
  type SkillEntrant,
  type SkillResult,
} from "../src/index.ts";
import { minRawForPublic, publicRating } from "../src/public.ts";

test.each(["elo", "skill"] as const)("%s の公開レートが切り替わる境目", (system) => {
  for (const value of [-12345, -1, 0, 1, 250, 251, 1499, 1500, 1501, 12345]) {
    const raw = minRawForPublic(system, value);
    // 境目の直前にある浮動小数点数を作る。
    const bits = new DataView(new ArrayBuffer(8));
    bits.setFloat64(0, raw);
    bits.setBigUint64(0, bits.getBigUint64(0) + (raw < 0 ? 1n : -1n));
    expect(publicRating(system, raw)).toBeGreaterThanOrEqual(value);
    expect(publicRating(system, bits.getFloat64(0))).toBeLessThan(value);
  }
});

// 期待値は旧版（tetraboard-2026 の packages/contexts/rating）をリポジトリの外で動かして作った。入力は作り物
const eloCases: [number, number, EloEntrant["kind"], number, number, number][] = [
  [1500, 1500, "human", 1, 0, 1532],
  [1500, 1700, "human", 1, 0, 1548.6238033054692],
  [1820.37, 1455.5, "human", 1, 0, 1827.3499540405592],
  [1234.5678, 2100, "human", 1, 0, 1298.1316561667475],
  [1650, 1650.25, "human", 1, 0, 1682.023025846956],
  [1500, 1500, "human", 0.5, 0, 1500],
  [1500, 1700, "human", 0.5, 0, 1516.6238033054692],
  [1820.37, 1455.5, "human", 0.5, 0, 1795.3499540405592],
  [1234.5678, 2100, "human", 0.5, 0, 1266.1316561667475],
  [1650, 1650.25, "human", 0.5, 0, 1650.023025846956],
  [1500, 1500, "human", 0, 0, 1468],
  [1500, 1700, "human", 0, 0, 1484.6238033054692],
  [1820.37, 1455.5, "human", 0, 0, 1763.3499540405592],
  [1234.5678, 2100, "human", 0, 0, 1234.1316561667475],
  [1650, 1650.25, "human", 0, 0, 1618.023025846956],
  [1500, 1500, "human", 1, 4, 1532],
  [1500, 1700, "human", 1, 4, 1548.6238033054692],
  [1820.37, 1455.5, "human", 1, 4, 1827.3499540405592],
  [1234.5678, 2100, "human", 1, 4, 1298.1316561667475],
  [1650, 1650.25, "human", 1, 4, 1682.023025846956],
  [1500, 1500, "human", 0.5, 4, 1500],
  [1500, 1700, "human", 0.5, 4, 1516.6238033054692],
  [1820.37, 1455.5, "human", 0.5, 4, 1795.3499540405592],
  [1234.5678, 2100, "human", 0.5, 4, 1266.1316561667475],
  [1650, 1650.25, "human", 0.5, 4, 1650.023025846956],
  [1500, 1500, "human", 0, 4, 1468],
  [1500, 1700, "human", 0, 4, 1484.6238033054692],
  [1820.37, 1455.5, "human", 0, 4, 1763.3499540405592],
  [1234.5678, 2100, "human", 0, 4, 1234.1316561667475],
  [1650, 1650.25, "human", 0, 4, 1618.023025846956],
  [1500, 1500, "human", 1, 5, 1516],
  [1500, 1700, "human", 1, 5, 1524.3119016527346],
  [1820.37, 1455.5, "human", 1, 5, 1823.8599770202795],
  [1234.5678, 2100, "human", 1, 5, 1266.3497280833737],
  [1650, 1650.25, "human", 1, 5, 1666.011512923478],
  [1500, 1500, "human", 0.5, 5, 1500],
  [1500, 1700, "human", 0.5, 5, 1508.3119016527346],
  [1820.37, 1455.5, "human", 0.5, 5, 1807.8599770202795],
  [1234.5678, 2100, "human", 0.5, 5, 1250.3497280833737],
  [1650, 1650.25, "human", 0.5, 5, 1650.011512923478],
  [1500, 1500, "human", 0, 5, 1484],
  [1500, 1700, "human", 0, 5, 1492.3119016527346],
  [1820.37, 1455.5, "human", 0, 5, 1791.8599770202795],
  [1234.5678, 2100, "human", 0, 5, 1234.3497280833737],
  [1650, 1650.25, "human", 0, 5, 1634.011512923478],
  [1500, 1500, "human", 1, 12, 1516],
  [1500, 1700, "human", 1, 12, 1524.3119016527346],
  [1820.37, 1455.5, "human", 1, 12, 1823.8599770202795],
  [1234.5678, 2100, "human", 1, 12, 1266.3497280833737],
  [1650, 1650.25, "human", 1, 12, 1666.011512923478],
  [1500, 1500, "human", 0.5, 12, 1500],
  [1500, 1700, "human", 0.5, 12, 1508.3119016527346],
  [1820.37, 1455.5, "human", 0.5, 12, 1807.8599770202795],
  [1234.5678, 2100, "human", 0.5, 12, 1250.3497280833737],
  [1650, 1650.25, "human", 0.5, 12, 1650.011512923478],
  [1500, 1500, "human", 0, 12, 1484],
  [1500, 1700, "human", 0, 12, 1492.3119016527346],
  [1820.37, 1455.5, "human", 0, 12, 1791.8599770202795],
  [1234.5678, 2100, "human", 0, 12, 1234.3497280833737],
  [1650, 1650.25, "human", 0, 12, 1634.011512923478],
  [1500, 1500, "cpu", 1, 0, 1524],
  [1500, 1700, "cpu", 1, 0, 1536.467852479102],
  [1820.37, 1455.5, "cpu", 1, 0, 1825.6049655304193],
  [1234.5678, 2100, "cpu", 1, 0, 1282.2406921250606],
  [1650, 1650.25, "cpu", 1, 0, 1674.0172693852169],
  [1500, 1500, "cpu", 0.5, 0, 1500],
  [1500, 1700, "cpu", 0.5, 0, 1512.467852479102],
  [1820.37, 1455.5, "cpu", 0.5, 0, 1801.6049655304193],
  [1234.5678, 2100, "cpu", 0.5, 0, 1258.2406921250606],
  [1650, 1650.25, "cpu", 0.5, 0, 1650.0172693852169],
  [1500, 1500, "cpu", 0, 0, 1476],
  [1500, 1700, "cpu", 0, 0, 1488.467852479102],
  [1820.37, 1455.5, "cpu", 0, 0, 1777.6049655304193],
  [1234.5678, 2100, "cpu", 0, 0, 1234.2406921250606],
  [1650, 1650.25, "cpu", 0, 0, 1626.0172693852169],
  [1500, 1500, "cpu", 1, 4, 1524],
  [1500, 1700, "cpu", 1, 4, 1536.467852479102],
  [1820.37, 1455.5, "cpu", 1, 4, 1825.6049655304193],
  [1234.5678, 2100, "cpu", 1, 4, 1282.2406921250606],
  [1650, 1650.25, "cpu", 1, 4, 1674.0172693852169],
  [1500, 1500, "cpu", 0.5, 4, 1500],
  [1500, 1700, "cpu", 0.5, 4, 1512.467852479102],
  [1820.37, 1455.5, "cpu", 0.5, 4, 1801.6049655304193],
  [1234.5678, 2100, "cpu", 0.5, 4, 1258.2406921250606],
  [1650, 1650.25, "cpu", 0.5, 4, 1650.0172693852169],
  [1500, 1500, "cpu", 0, 4, 1476],
  [1500, 1700, "cpu", 0, 4, 1488.467852479102],
  [1820.37, 1455.5, "cpu", 0, 4, 1777.6049655304193],
  [1234.5678, 2100, "cpu", 0, 4, 1234.2406921250606],
  [1650, 1650.25, "cpu", 0, 4, 1626.0172693852169],
  [1500, 1500, "cpu", 1, 5, 1508],
  [1500, 1700, "cpu", 1, 5, 1512.1559508263674],
  [1820.37, 1455.5, "cpu", 1, 5, 1822.1149885101397],
  [1234.5678, 2100, "cpu", 1, 5, 1250.458764041687],
  [1650, 1650.25, "cpu", 1, 5, 1658.0057564617389],
  [1500, 1500, "cpu", 0.5, 5, 1500],
  [1500, 1700, "cpu", 0.5, 5, 1504.1559508263674],
  [1820.37, 1455.5, "cpu", 0.5, 5, 1814.1149885101397],
  [1234.5678, 2100, "cpu", 0.5, 5, 1242.458764041687],
  [1650, 1650.25, "cpu", 0.5, 5, 1650.0057564617389],
  [1500, 1500, "cpu", 0, 5, 1492],
  [1500, 1700, "cpu", 0, 5, 1496.1559508263674],
  [1820.37, 1455.5, "cpu", 0, 5, 1806.1149885101397],
  [1234.5678, 2100, "cpu", 0, 5, 1234.458764041687],
  [1650, 1650.25, "cpu", 0, 5, 1642.0057564617389],
  [1500, 1500, "cpu", 1, 12, 1508],
  [1500, 1700, "cpu", 1, 12, 1512.1559508263674],
  [1820.37, 1455.5, "cpu", 1, 12, 1822.1149885101397],
  [1234.5678, 2100, "cpu", 1, 12, 1250.458764041687],
  [1650, 1650.25, "cpu", 1, 12, 1658.0057564617389],
  [1500, 1500, "cpu", 0.5, 12, 1500],
  [1500, 1700, "cpu", 0.5, 12, 1504.1559508263674],
  [1820.37, 1455.5, "cpu", 0.5, 12, 1814.1149885101397],
  [1234.5678, 2100, "cpu", 0.5, 12, 1242.458764041687],
  [1650, 1650.25, "cpu", 0.5, 12, 1650.0057564617389],
  [1500, 1500, "cpu", 0, 12, 1492],
  [1500, 1700, "cpu", 0, 12, 1496.1559508263674],
  [1820.37, 1455.5, "cpu", 0, 12, 1806.1149885101397],
  [1234.5678, 2100, "cpu", 0, 12, 1234.458764041687],
  [1650, 1650.25, "cpu", 0, 12, 1642.0057564617389],
];

// 期待値は旧版（tetraboard-2026 の packages/contexts/rating）をリポジトリの外で動かして作った。入力は作り物
const skillCases: {
  name: string;
  entrants: SkillEntrant[];
  ranks: number[];
  expected: (SkillResult | null)[];
}[] = [
  {
    name: "4 人とも初めて",
    entrants: [
      { kind: "human", mu: 25, sigma: 8.333333333333334, games: 0 },
      { kind: "human", mu: 25, sigma: 8.333333333333334, games: 0 },
      { kind: "human", mu: 25, sigma: 8.333333333333334, games: 0 },
      { kind: "human", mu: 25, sigma: 8.333333333333334, games: 0 },
    ],
    ranks: [1, 2, 3, 4],
    expected: [
      { mu: 27.795252672501135, sigma: 8.263571791259416, games: 1 },
      { mu: 26.55291815138952, sigma: 8.17961798837266, games: 1 },
      { mu: 24.689416369722096, sigma: 8.084127880168786, games: 1 },
      { mu: 20.962412806387245, sigma: 8.084127880168786, games: 1 },
    ],
  },
  {
    name: "4 人とも認定後で上限 32",
    entrants: [
      { kind: "human", mu: 22, sigma: 6.5, games: 5 },
      { kind: "human", mu: 30, sigma: 7.2, games: 8 },
      { kind: "human", mu: 26.4, sigma: 2.1, games: 40 },
      { kind: "human", mu: 18.75, sigma: 5.9, games: 6 },
    ],
    ranks: [1, 2, 3, 4],
    expected: [
      { mu: 22.64, sigma: 6.450207136743686, games: 6 },
      { mu: 30.64, sigma: 6.974978951206195, games: 9 },
      { mu: 26.320392778819826, sigma: 2.099421555464519, games: 41 },
      { mu: 18.12, sigma: 5.788133847917818, games: 7 },
    ],
  },
  {
    name: "人間 1 人と CPU 3 つ、認定後で上がる上限 24",
    entrants: [
      { kind: "human", mu: 24.3, sigma: 6.8, games: 9 },
      { kind: "cpu", mu: 31 },
      { kind: "cpu", mu: 31 },
      { kind: "cpu", mu: 31 },
    ],
    ranks: [1, 2, 3, 4],
    expected: [{ mu: 24.78, sigma: 6.692681332492344, games: 10 }, null, null, null],
  },
  {
    name: "人間 1 人と CPU 3 つ、認定後で下がる上限 24",
    entrants: [
      { kind: "cpu", mu: 19 },
      { kind: "cpu", mu: 19 },
      { kind: "human", mu: 27.9, sigma: 6.1, games: 15 },
      { kind: "cpu", mu: 19 },
    ],
    ranks: [1, 2, 4, 3],
    expected: [null, null, { mu: 27.42, sigma: 5.659953742843003, games: 16 }, null],
  },
  {
    name: "人間 1 人と CPU 3 つ、認定中の 5 局目は上限なし",
    entrants: [
      { kind: "human", mu: 24.3, sigma: 6.8, games: 4 },
      { kind: "cpu", mu: 31 },
      { kind: "cpu", mu: 31 },
      { kind: "cpu", mu: 31 },
    ],
    ranks: [1, 2, 3, 4],
    expected: [{ mu: 27.896418224428466, sigma: 6.692681332492344, games: 5 }, null, null, null],
  },
  {
    name: "人間 1 人と CPU 3 つ、上限に届かない",
    entrants: [
      { kind: "human", mu: 25.6, sigma: 1.8, games: 120 },
      { kind: "cpu", mu: 23 },
      { kind: "cpu", mu: 25 },
      { kind: "cpu", mu: 27 },
    ],
    ranks: [3, 1, 2, 4],
    expected: [{ mu: 25.5845568876844, sigma: 1.7966480183917843, games: 121 }, null, null, null],
  },
  {
    name: "人間 2 人と CPU 2 つ、同順位あり",
    entrants: [
      { kind: "human", mu: 26.2, sigma: 3.3, games: 21 },
      { kind: "cpu", mu: 25 },
      { kind: "human", mu: 21.4, sigma: 7.7, games: 2 },
      { kind: "cpu", mu: 28 },
    ],
    ranks: [1, 3, 1, 4],
    expected: [
      { mu: 26.412684382779577, sigma: 3.2941410301838503, games: 22 },
      null,
      { mu: 23.000003436371397, sigma: 7.545745210821315, games: 3 },
      null,
    ],
  },
  {
    name: "人間 3 人と CPU 1 つ、2 位が 3 席",
    entrants: [
      { kind: "human", mu: 29.1, sigma: 4.4, games: 33 },
      { kind: "human", mu: 23.8, sigma: 5.6, games: 7 },
      { kind: "human", mu: 25, sigma: 8.333333333333334, games: 0 },
      { kind: "cpu", mu: 22 },
    ],
    ranks: [1, 2, 2, 2],
    expected: [
      { mu: 29.58, sigma: 4.384986217590228, games: 34 },
      { mu: 23.32, sigma: 5.52573731247096, games: 8 },
      { mu: 23.5916444541405, sigma: 7.941666477090251, games: 1 },
      null,
    ],
  },
  {
    name: "4 人とも同順位",
    entrants: [
      { kind: "human", mu: 30.5, sigma: 3.1, games: 50 },
      { kind: "human", mu: 20.25, sigma: 4.2, games: 11 },
      { kind: "human", mu: 25.5, sigma: 6.6, games: 3 },
      { kind: "human", mu: 27, sigma: 2.4, games: 70 },
    ],
    ranks: [1, 1, 1, 1],
    expected: [
      { mu: 30.418533991832206, sigma: 3.0951347541057115, games: 51 },
      { mu: 20.394734961460177, sigma: 4.189508176586472, games: 12 },
      { mu: 25.561367338439812, sigma: 6.5037238744272265, games: 4 },
      { mu: 26.993430377591817, sigma: 2.399615927743565, games: 71 },
    ],
  },
  {
    name: "4 人とも認定後で下がる上限 32",
    entrants: [
      { kind: "human", mu: 24, sigma: 7.9, games: 5 },
      { kind: "human", mu: 25, sigma: 7.9, games: 5 },
      { kind: "human", mu: 26, sigma: 7.9, games: 5 },
      { kind: "human", mu: 27, sigma: 7.9, games: 5 },
    ],
    ranks: [4, 3, 2, 1],
    expected: [
      { mu: 23.36, sigma: 7.677817989217758, games: 6 },
      { mu: 24.68692925222054, sigma: 7.673119721001682, games: 6 },
      { mu: 26.64, sigma: 7.755977136877391, games: 6 },
      { mu: 27.64, sigma: 7.832582475181457, games: 6 },
    ],
  },
];

// 期待値は旧版（tetraboard-2026 の packages/contexts/rating）をリポジトリの外で動かして作った。入力は作り物
const publicSkillCases: [number, number][] = [
  [25, 1500],
  [24.988, 1499],
  [24.992, 1500],
  [25.01, 1501],
  [24.99, 1500],
  [31.4321, 1822],
  [12.3456, 867],
  [-5.03, -1],
  [74.99, 3999],
];

test.each(eloCases)(
  "Elo の旧版と一致する（%#）",
  (rating, opponent, kind, score, games, expected) => {
    const ranks =
      score === 1 ? ([1, 2] as const) : score === 0.5 ? ([1, 1] as const) : ([2, 1] as const);
    const opponentEntrant: EloEntrant =
      kind === "human" ? { kind, rating: opponent, games: 7 } : { kind, rating: opponent };
    const [result] = rateElo([{ kind: "human", rating, games }, opponentEntrant], ranks);
    expect(result?.rating).toBe(expected);
    expect(result?.games).toBe(games + 1);
  },
);

test.each(skillCases)("OpenSkill の旧版と一致する（$name）", ({ entrants, ranks, expected }) => {
  expect(rateSkill(entrants, ranks)).toEqual(expected);
});

test.each(publicSkillCases)("μ が %s の公開レートは %s", (mu, expected) => {
  expect(publicSkillRating(mu)).toBe(expected);
});

test("人間どうしの Elo は両席とも対局前のレートで計算する", () => {
  expect(
    rateElo(
      [
        { kind: "human", rating: 1500, games: 4 },
        { kind: "human", rating: 1500, games: 5 },
      ],
      [1, 2],
    ),
  ).toEqual([
    { rating: 1532, games: 5 },
    { rating: 1484, games: 6 },
  ]);
});

test.each([
  [0, true],
  [4, true],
  [5, false],
  [6, false],
] as const)("対局前の局数が %s のとき認定中かどうかは %s", (games, expected) =>
  expect(isPlacement(games)).toBe(expected),
);

test("同じ Elo レートどうしの期待得点は 0.5", () => {
  expect(eloExpected(1500, 1500)).toBe(0.5);
});

test("表示用の Elo レートは整数に丸める", () => {
  expect(publicEloRating(1500.5)).toBe(1501);
});

const eloHuman = { kind: "human", rating: 1500, games: 0 } as const;
const eloCpu = { kind: "cpu", rating: 1500 } as const;
const skillHuman = { kind: "human", mu: 25, sigma: 8, games: 0 } as const;
const skillCpu = { kind: "cpu", mu: 25 } as const;

test("Elo の席数と順位を検査する", () => {
  const entrants = [eloHuman, eloCpu] as const;
  const ranks = [1, 2] as const;
  expect(() => rateElo([eloHuman] as unknown as typeof entrants, ranks)).toThrow(Error);
  expect(() => rateElo(entrants, [1] as unknown as typeof ranks)).toThrow(Error);
  expect(() => rateElo(entrants, [2, 2])).toThrow(Error);
  expect(() => rateElo(entrants, [1, 3])).toThrow(Error);
});

test("OpenSkill の席数と競技順位を検査する", () => {
  const entrants = [skillHuman, skillCpu, skillCpu, skillCpu];
  expect(() => rateSkill(entrants.slice(1), [1, 2, 3, 4])).toThrow(Error);
  expect(() => rateSkill(entrants, [1, 2, 3])).toThrow(Error);
  expect(() => rateSkill(entrants, [1, 1, 2, 4])).toThrow(Error);
  expect(() => rateSkill(entrants, [2, 2, 3, 4])).toThrow(Error);
});

test("CPU だけの対局を拒む", () => {
  expect(() => rateElo([eloCpu, eloCpu], [1, 2])).toThrow(Error);
  expect(() => rateSkill([skillCpu, skillCpu, skillCpu, skillCpu], [1, 2, 3, 4])).toThrow(Error);
});

test.each([-1, 0.5, NaN, Infinity])("局数 %s を拒む", (games) => {
  expect(() => rateElo([{ ...eloHuman, games }, eloCpu], [1, 2])).toThrow(Error);
  expect(() =>
    rateSkill([{ ...skillHuman, games }, skillCpu, skillCpu, skillCpu], [1, 2, 3, 4]),
  ).toThrow(Error);
});

test.each([NaN, Infinity, -Infinity])("有限でないレートや μ、σ（%s）を拒む", (value) => {
  expect(() => rateElo([eloHuman, { ...eloCpu, rating: value }], [1, 2])).toThrow(Error);
  expect(() =>
    rateSkill([skillHuman, { ...skillCpu, mu: value }, skillCpu, skillCpu], [1, 2, 3, 4]),
  ).toThrow(Error);
  expect(() =>
    rateSkill([{ ...skillHuman, sigma: value }, skillCpu, skillCpu, skillCpu], [1, 2, 3, 4]),
  ).toThrow(Error);
});

test.each([0, -1])("正でない σ（%s）を拒む", (sigma) => {
  expect(() =>
    rateSkill([{ ...skillHuman, sigma }, skillCpu, skillCpu, skillCpu], [1, 2, 3, 4]),
  ).toThrow(Error);
});

test("入力の配列と参加者を書き換えない", () => {
  const eloEntrants = Object.freeze([
    Object.freeze({ ...eloHuman }),
    Object.freeze({ ...eloCpu }),
  ] as const);
  const eloRanks = Object.freeze([2, 1] as const);
  expect(rateElo(eloEntrants, eloRanks)).toEqual([{ rating: 1476, games: 1 }, null]);

  const frozenCpu = Object.freeze({ ...skillCpu });
  const skillEntrants = Object.freeze([
    Object.freeze({ ...skillHuman }),
    frozenCpu,
    frozenCpu,
    frozenCpu,
  ]);
  const skillRanks = Object.freeze([4, 1, 2, 3]);
  const [human, ...cpus] = rateSkill(skillEntrants, skillRanks);
  expect(human?.games).toBe(1);
  expect(cpus).toEqual([null, null, null]);
});
