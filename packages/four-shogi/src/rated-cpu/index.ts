import { type Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import { chooseDeepWithWork, type DeepSearchConfig } from "../cpu/deep.ts";
import { defaultDeepWeights } from "../cpu/fast/evaluate.ts";
import type { FourShogiView } from "../rules.ts";
import { ratedCpuRatings } from "./ratings.ts";

const candidateF = {
  shape: "deep",
  strategy: "paranoid",
  weights: {
    ...defaultDeepWeights,
    threatenedEscape: 48,
    trappedKing: 110,
    unguardedLoss: 0.9,
  },
  depth: 9,
  firstWidth: 32,
  rootWidth: 12,
  width: 6,
  work: 2_150_000,
  extensions: 3,
  reusePlies: 2,
  positionalOrdering: true,
  margin: 10,
  temperature: 4,
} as const satisfies DeepSearchConfig;

// ソロの Lv1〜3 の設定とは別に持つ。
export const ratedCandidates = {
  A: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    extendCheck: false,
    risk: 0.5,
    margin: 400,
    temperature: 120,
  },
  B: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    extendCheck: false,
    risk: 1,
    margin: 150,
    temperature: 45,
  },
  C: {
    shape: "maxn",
    depth: 2,
    rootWidth: 16,
    width: 8,
    work: 150_000,
    extendCheck: false,
    risk: 1,
    margin: 80,
    temperature: 30,
  },
  D: {
    shape: "paranoid",
    depth: 4,
    rootWidth: 24,
    width: 8,
    work: 400_000,
    extendCheck: true,
    risk: 1,
    margin: 20,
    temperature: 8,
  },
  E: {
    shape: "deep",
    strategy: "paranoid",
    weights: defaultDeepWeights,
    depth: 7,
    rootWidth: 14,
    width: 5,
    work: 1_350_000,
    extensions: 2,
    margin: 12,
    temperature: 5,
  },
  F: candidateF,
  G: { ...candidateF, strategy: "brs", evalOrdering: 3, quiescence: 4, history: true },
} as const satisfies Record<string, CpuSearchConfig | DeepSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

// 新旧の混ぜた卓と、旧版 1 席 対 新しい段 3 席などの卓を使い、旧版の段を旧版の μ に固定して
// 基準の μ を当てはめた（ADR 0064 の決定 6、0079 の決定 1）。E は F と段の差が測れないので公開しない。
const candidates = [
  { id: "four-shogi-rated-1-v1", candidate: "A" },
  { id: "four-shogi-rated-2-v1", candidate: "B" },
  { id: "four-shogi-rated-3-v1", candidate: "C" },
  { id: "four-shogi-rated-4-v1", candidate: "D" },
  { id: "four-shogi-rated-5-v1", candidate: "F" },
  { id: "four-shogi-rated-6-v1", candidate: "G" },
] as const satisfies readonly { id: string; candidate: RatedCandidate }[];

const published = candidates.map((tier) => ({ ...tier, rating: ratedCpuRatings[tier.id]! }));

export function chooseRatedCandidate(
  view: FourShogiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
) {
  const config = ratedCandidates[candidate];
  if (config.shape !== "deep") return chooseWithConfig(view, seat, config, random);
  return chooseGuardedDeep(view, seat, config, candidate, random).action;
}

export function chooseGuardedDeep(
  view: FourShogiView,
  seat: Seat,
  config: DeepSearchConfig,
  candidate: string,
  random: () => number,
) {
  const choice = chooseDeepWithWork(view, seat, config, random);
  if (!choice.mismatch) return choice;
  // 速い進め方が規則とずれた。合法な候補が残ればそれを、なければ D の読みで指す（ADR 0079 の決定 2）。
  console.error("レート戦の CPU の速い進め方が規則とずれました", candidate, view.moveNumber);
  return {
    ...choice,
    action: choice.action ?? chooseWithConfig(view, seat, ratedCandidates.D, random),
  };
}

export const ratedCpu = {
  tiers: published.map(({ id, rating }) => ({ id, rating })),
  choose(view: FourShogiView, seat: Seat, tierId: string, random: () => number) {
    const tier = published.find(({ id }) => id === tierId);
    if (!tier) throw new Error(`レート戦の CPU の段がありません: ${tierId}`);
    return chooseRatedCandidate(view, seat, tier.candidate, random);
  },
};
