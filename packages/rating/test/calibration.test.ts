import { expect, test } from "vitest";
import { fitEloTiers, fitSkillTiers, type CalibrationGame } from "../src/calibration.ts";

// 既知の μ の 4 段の四人卓を、各着順の確率に比例する局数だけ作る。
const knownMu = { A: 20, B: 25, C: 28, D: 33 };
const knownGames = (() => {
  const scale = Math.sqrt(4 * (1 + (25 / 6) ** 2));
  const games: CalibrationGame[] = [];
  function add(ordered: string[], remaining: (keyof typeof knownMu)[], probability: number) {
    if (!remaining.length) {
      const game = ordered.map((name, seat) => ({ name, rank: seat + 1 }));
      for (let i = 0; i < Math.round(1000 * probability); i++) games.push(game);
      return;
    }
    const total = remaining.reduce((sum, name) => sum + Math.exp(knownMu[name] / scale), 0);
    for (const name of remaining)
      add(
        [...ordered, name],
        remaining.filter((other) => other !== name),
        (probability * Math.exp(knownMu[name] / scale)) / total,
      );
  }
  add([], ["A", "B", "C", "D"], 1);
  return games;
})();

// 当てはめ 1 回は数百回の反復を回すので、再標本化の回数がそのまま時間になる。
// CI で並列のテストと CPU を取り合っても速く通るよう、ここでは回数を絞る。
// 既定の 200 回での当てはめは、bench（四人将棋の rated-match）で回す。

test("既知の μ から作った四人卓の順位を当てはめ、μ を取り戻す", () => {
  const fitted = fitSkillTiers(knownGames, { anchor: "B", bootstrapSamples: 0 });
  expect(fitted.map(({ name }) => name)).toEqual(["A", "B", "C", "D"]);
  for (const tier of fitted) {
    expect(Math.abs(tier.mu - knownMu[tier.name as keyof typeof knownMu])).toBeLessThan(0.2);
    expect(tier.confidence95).toBeNull();
  }
});

test("同じ種では同じ区間を返し、区間は推定値を含む", () => {
  const options = { anchor: "B", bootstrapSamples: 5, seed: 12 };
  const fitted = fitSkillTiers(knownGames, options);
  expect(fitSkillTiers(knownGames, options)).toEqual(fitted);
  for (const tier of fitted) {
    expect(tier.confidence95![0]).toBeLessThanOrEqual(tier.mu);
    expect(tier.confidence95![1]).toBeGreaterThanOrEqual(tier.mu);
  }
  expect(fitted.find(({ name }) => name === "B")?.confidence95).toEqual([25, 25]);
});

test("Elo は尺度 400 で引分を 0.5 として当てはめる", () => {
  const games = [
    ...Array.from({ length: 18 }, () => [1, 2]),
    ...Array.from({ length: 3 }, () => [2, 1]),
    ...Array.from({ length: 4 }, () => [1, 1]),
  ].map(([a, b]) => [
    { name: "A", rank: a! },
    { name: "B", rank: b! },
  ]);
  const options = { anchors: { A: 1600 }, bootstrapSamples: 30, seed: 2 };
  const fitted = fitEloTiers(games, options);
  expect(fitEloTiers(games, options)).toEqual(fitted);
  expect(fitted[0]?.rating).toBe(1600);
  expect(fitted[1]?.rating).toBeCloseTo(1600 - 400 * Math.log10(4), 4);
});

test("四人卓の同順位に席順の影響がない", () => {
  const tied = [
    { name: "A", rank: 1 },
    { name: "B", rank: 1 },
    { name: "C", rank: 3 },
    { name: "D", rank: 4 },
  ];
  const other = [
    { name: "D", rank: 1 },
    { name: "C", rank: 2 },
    { name: "B", rank: 3 },
    { name: "A", rank: 4 },
  ];
  const options = { anchors: { C: 23, D: 27 }, bootstrapSamples: 0 };
  expect(fitSkillTiers([tied, other], options)).toEqual(
    fitSkillTiers([tied.toReversed(), other], options),
  );
  expect(
    fitSkillTiers([tied, other], options)
      .map(({ name, mu }) => [name, mu])
      .slice(2),
  ).toEqual([
    ["C", 23],
    ["D", 27],
  ]);
});

test("全勝で有限の最尤値がないときは探索範囲の端を示す", () => {
  const game = [
    { name: "A", rank: 1 },
    { name: "B", rank: 2 },
  ];
  const fitted = fitEloTiers([game], { anchor: "B", bootstrapSamples: 3 });
  expect(fitted[0]).toMatchObject({ name: "A", atLimit: true, bootstrapAtLimit: 3 });
});
