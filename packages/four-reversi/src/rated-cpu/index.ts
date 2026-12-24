import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import type { FourReversiAction, FourReversiView } from "../game.ts";

// ソロの Lv1〜3 の設定とは別に持つ。
export const ratedCandidates = {
  A: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    endgameEmpty: 0,
    margin: 400,
    temperature: 120,
  },
  B: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    endgameEmpty: 0,
    margin: 150,
    temperature: 40,
  },
  C: {
    shape: "maxn",
    depth: 2,
    rootWidth: 10,
    width: Infinity,
    work: 40_000,
    endgameEmpty: 0,
    margin: 40,
    temperature: 10,
  },
  D: {
    shape: "paranoid",
    depth: 4,
    rootWidth: 16,
    width: 8,
    work: 600_000,
    endgameEmpty: 8,
    margin: 10,
    temperature: 3,
  },
} as const satisfies Record<string, CpuSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

export function chooseRatedCandidate(
  view: FourReversiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
): FourReversiAction | null {
  return chooseWithConfig(view, seat, ratedCandidates[candidate], random);
}
