import { expect, test } from "vitest";
import { ratedCpuProblems, ratedCpuTier } from "../src/index.ts";
import { janken } from "./janken.ts";

const tiers = [
  { id: "janken-rated-1-v2", rating: 1500 },
  { id: "janken-rated-2-v1", rating: 1600 },
];
const definition = { ...janken, rating: "elo" as const, ratedCpu: { tiers, choose: () => null } };

test("方式と段の表が正しければ問題がなく、ID で段を引ける", () => {
  expect(ratedCpuProblems(definition)).toEqual([]);
  expect(ratedCpuTier(definition, tiers[1]!.id)).toEqual(tiers[1]);
  expect(ratedCpuTier(definition, "janken-rated-2-v2")).toBeNull();
  expect(ratedCpuProblems(janken)).toEqual([]);
  expect(ratedCpuTier(janken, tiers[0]!.id)).toBeNull();
});

test("レートの方式が必要", () => {
  expect(ratedCpuProblems({ ...definition, rating: "none" })).toEqual(["レートの方式がありません"]);
});

test.each([
  ["janken-rated-1-v1", "janken-rated-3-v1"],
  ["janken-rated-2-v1", "janken-rated-1-v1"],
] as const)("段の番号には飛びがあっても、レート順と違ってもよい（%s、%s）", (first, second) => {
  const ratedCpu = {
    ...definition.ratedCpu,
    tiers: [
      { id: first, rating: 1500 },
      { id: second, rating: 1600 },
    ],
  };
  expect(ratedCpuProblems({ ...definition, ratedCpu })).toEqual([]);
});

test.each([
  ["段が 2 つ未満", tiers.slice(0, 1)],
  ["段の ID が重複", [tiers[0]!, { ...tiers[1]!, id: tiers[0]!.id }]],
  ["段の番号が重複", [tiers[0]!, { ...tiers[1]!, id: "janken-rated-1-v1" }]],
  ["形式に合いません", [tiers[0]!, { ...tiers[1]!, id: "other-rated-2-v1" }]],
  ["形式に合いません", [tiers[0]!, { ...tiers[1]!, id: "janken-rated-2-v0" }]],
  ["形式に合いません", [tiers[0]!, { ...tiers[1]!, id: "janken-rated-0-v1" }]],
  ["形式に合いません", [tiers[0]!, { ...tiers[1]!, id: "janken-rated-02-v1" }]],
  ["形式に合いません", [tiers[0]!, { ...tiers[1]!, id: "janken-rated-2-v01" }]],
  ["有限数ではありません", [tiers[0]!, { ...tiers[1]!, rating: Infinity }]],
  ["前の段より大きくありません", [tiers[0]!, { ...tiers[1]!, rating: tiers[0]!.rating }]],
] as const)("不正な表を検出する（%s）", (expected, invalid) => {
  expect(
    ratedCpuProblems({ ...definition, ratedCpu: { ...definition.ratedCpu, tiers: invalid } }),
  ).toEqual(expect.arrayContaining([expect.stringContaining(expected)]));
});
