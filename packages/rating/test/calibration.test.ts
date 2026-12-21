import { expect, test } from "vitest";
import { fitEloTiers, fitSkillTiers, type CalibrationGame } from "../src/calibration.ts";

test("既知の μ から作った四人卓の順位を当てはめ、同じ種で同じ区間を返す", () => {
  const mu = { A: 20, B: 25, C: 28, D: 33 };
  const scale = Math.sqrt(4 * (1 + (25 / 6) ** 2));
  const games: CalibrationGame[] = [];
  // 各着順をその確率に比例する局数だけ作る。
  function add(ordered: string[], remaining: (keyof typeof mu)[], probability: number) {
    if (!remaining.length) {
      const game = ordered.map((name, seat) => ({ name, rank: seat + 1 }));
      for (let i = 0; i < Math.round(1000 * probability); i++) games.push(game);
      return;
    }
    const total = remaining.reduce((sum, name) => sum + Math.exp(mu[name] / scale), 0);
    for (const name of remaining)
      add(
        [...ordered, name],
        remaining.filter((other) => other !== name),
        (probability * Math.exp(mu[name] / scale)) / total,
      );
  }
  add([], ["A", "B", "C", "D"], 1);
  const options = { anchor: "B", bootstrapSamples: 30, seed: 12 };
  const fitted = fitSkillTiers(games, options);
  expect(fitSkillTiers(games, options)).toEqual(fitted);
  for (const tier of fitted) {
    expect(Math.abs(tier.mu - mu[tier.name as keyof typeof mu])).toBeLessThan(0.2);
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
