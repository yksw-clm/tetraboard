import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import { chooseDeepWithWork, type DeepChoice, type DeepSearchConfig } from "../cpu/deep.ts";
import { defaultDeepWeights } from "../cpu/fast/evaluate.ts";
import type { FourReversiAction, FourReversiView } from "../game.ts";
import { readWork } from "../work.ts";

const candidateE = {
  shape: "deep",
  strategy: "brs",
  weights: defaultDeepWeights,
  depth: 12,
  rootWidth: 12,
  width: 8,
  work: 1_650_000,
  endgameEmpty: 10,
  margin: 8,
  temperature: 3,
} as const satisfies DeepSearchConfig;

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
  E: candidateE,
  P: { ...candidateE, strategy: "paranoid" },
  F: {
    ...candidateE,
    depth: 16,
    rootWidth: 14,
    width: 10,
    work: 4_300_000,
    endgameEmpty: 14,
    margin: 4,
    temperature: 2,
  },
} as const satisfies Record<string, CpuSearchConfig | DeepSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

export function chooseRatedCandidate(
  view: FourReversiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
): FourReversiAction | null {
  const config = ratedCandidates[candidate];
  return config.shape === "deep"
    ? chooseGuardedDeep(view, seat, config, candidate, random).action
    : chooseWithConfig(view, seat, config, random);
}

export function chooseGuardedDeep(
  view: FourReversiView,
  seat: Seat,
  config: DeepSearchConfig,
  candidate: string,
  random: () => number,
): DeepChoice {
  if (view.mode === "singles") {
    const choice = chooseDeepWithWork(view, seat, config, random);
    if (!choice.mismatch) return choice;
    console.error("レート戦の CPU の速い進め方が規則とずれました", candidate, view.moveCount);
    if (choice.action) return choice;
    const action = chooseWithConfig(view, seat, ratedCandidates.D, random);
    return { ...choice, action };
  }
  const action = chooseWithConfig(view, seat, ratedCandidates.D, random);
  return {
    action,
    work: readWork(),
    depth: 0,
    endgame: "not_attempted",
    shortcut: null,
    mismatch: false,
  };
}
