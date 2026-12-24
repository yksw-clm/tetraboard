import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import type { ReversiView } from "../game.ts";
import { ratedCpuRatings } from "./ratings.ts";

// ルーム内の 3 段の設定。ソロの Lv1〜3 とは別に持つ（ADR 0222 の決定 2）。
export const ratedCandidates = {
  "reversi-rated-1-v1": { depth: 1, work: Infinity, endgameEmpty: 0, margin: 150, temperature: 80 },
  "reversi-rated-2-v1": { depth: 2, work: Infinity, endgameEmpty: 0, margin: 150, temperature: 40 },
  "reversi-rated-3-v1": { depth: 3, work: 350_000, endgameEmpty: 0, margin: 60, temperature: 15 },
} as const satisfies Record<string, CpuSearchConfig>;

type RatedCandidate = keyof typeof ratedCandidates;

export const engineTierIds = [
  "reversi-rated-4-v1",
  "reversi-rated-5-v1",
  "reversi-rated-6-v1",
  "reversi-rated-7-v1",
] as const satisfies readonly string[];

export const ratedCpu = {
  tiers: [...Object.keys(ratedCandidates), ...engineTierIds].map((id) => ({
    id,
    rating: ratedCpuRatings[id]!,
  })),
  choose(view: ReversiView, seat: Seat, tierId: string, random: () => number) {
    if (Object.hasOwn(ratedCandidates, tierId)) {
      return chooseWithConfig(view, seat, ratedCandidates[tierId as RatedCandidate], random);
    }
    if (engineTierIds.some((id) => id === tierId)) {
      throw new Error(`この段は別の Worker で考えます: ${tierId}`);
    }
    throw new Error(`レート戦の CPU の段がありません: ${tierId}`);
  },
};
