import type { Seat } from "@tetraboard/game-core";
import type { SearchPosition } from "../cpu/position.ts";
import type { ShogiAction, ShogiView } from "../rules.ts";
import { chooseRated, type Choice, type TierConfig } from "./choose.ts";
import { evaluateWith, WEIGHT_COUNT } from "./evaluate.ts";
import { ratedCpuRatings } from "./ratings.ts";
import { weightData } from "./weight-data.ts";

let weights: Int16Array | null = null;
function loadWeights(): Int16Array {
  const bytes = Uint8Array.from(atob(weightData), (c) => c.charCodeAt(0));
  const loaded = new Int16Array(bytes.buffer);
  if (loaded.length !== WEIGHT_COUNT) throw new Error("評価の重みの数が合いません");
  return loaded;
}
export const evaluate = (position: SearchPosition) =>
  evaluateWith((weights ??= loadWeights()), position);

const strong = {
  depth: 64,
  work: 1_500_000,
  quiescence: 8,
  nullMove: true,
  reductions: true,
  futility: true,
  margin: 0,
  temperature: 1,
  bookPlies: 16,
  openingPlies: 24,
  openingMargin: 30,
  openingTemperature: 12,
} as const satisfies TierConfig;

// 段ごとの設定。弱い段は読みの深さと静止探索の手数を減らし、最善に近い手から広く選ぶ（ADR 0219）。
export const ratedCandidates = {
  A: { ...strong, depth: 1, quiescence: 2, margin: 150, temperature: 60, bookPlies: 4 },
  B: { ...strong, depth: 1, quiescence: 4, margin: 150, temperature: 60, bookPlies: 4 },
  C: { ...strong, depth: 2, margin: 60, temperature: 25, bookPlies: 8 },
  D: { ...strong, depth: 3, margin: 150, temperature: 60, bookPlies: 12 },
  E: strong,
} as const satisfies Record<string, TierConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

const candidates = [
  { id: "shogi-rated-1-v1", candidate: "A" },
  { id: "shogi-rated-2-v1", candidate: "B" },
  { id: "shogi-rated-3-v1", candidate: "C" },
  { id: "shogi-rated-4-v1", candidate: "D" },
  { id: "shogi-rated-5-v1", candidate: "E" },
] as const satisfies readonly { id: string; candidate: RatedCandidate }[];

export function chooseRatedCandidate(
  view: ShogiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
): Choice {
  return chooseRated(view, seat, ratedCandidates[candidate], evaluate, random);
}

export const ratedCpu = {
  tiers: candidates.map(({ id }) => ({ id, rating: ratedCpuRatings[id]! })),
  choose(view: ShogiView, seat: Seat, tierId: string, random: () => number): ShogiAction | null {
    const tier = candidates.find(({ id }) => id === tierId);
    if (!tier) throw new Error(`レート戦の CPU の段がありません: ${tierId}`);
    return chooseRatedCandidate(view, seat, tier.candidate, random).action;
  },
};
