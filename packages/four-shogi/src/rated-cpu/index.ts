import { type RatedCpuTier, type Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import type { FourShogiView } from "../game.ts";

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
    shape: "paranoid",
    depth: 4,
    rootWidth: 32,
    width: 10,
    work: 1_000_000,
    extendCheck: true,
    risk: 1,
    margin: 10,
    temperature: 3,
  },
} as const satisfies Record<string, CpuSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

// 強さの計測後に、公開する候補と基準の μ を決める。
const published = [
  { id: "four-shogi-rated-1-v1", rating: 22, candidate: "A" },
  { id: "four-shogi-rated-2-v1", rating: 25, candidate: "C" },
  { id: "four-shogi-rated-3-v1", rating: 27, candidate: "D" },
  { id: "four-shogi-rated-4-v1", rating: 28, candidate: "E" },
] as const satisfies readonly (RatedCpuTier & { candidate: RatedCandidate })[];

export function chooseRatedCandidate(
  view: FourShogiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
) {
  return chooseWithConfig(view, seat, ratedCandidates[candidate], random);
}

export const ratedCpu = {
  tiers: published.map(({ id, rating }) => ({ id, rating })),
  choose(view: FourShogiView, seat: Seat, tierId: string, random: () => number) {
    const tier = published.find(({ id }) => id === tierId);
    if (!tier) throw new Error(`レート戦の CPU の段がありません: ${tierId}`);
    return chooseRatedCandidate(view, seat, tier.candidate, random);
  },
};
