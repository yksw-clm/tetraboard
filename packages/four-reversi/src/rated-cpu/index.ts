import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import { chooseDeepWithWork, type DeepChoice, type DeepSearchConfig } from "../cpu/deep.ts";
import { defaultDeepWeights } from "../cpu/fast/evaluate.ts";
import { chooseMctsWithWork, type MctsChoice, type MctsSearchConfig } from "../cpu/mcts.ts";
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

const candidateM1 = {
  shape: "mcts",
  iterations: 4_000,
  work: 3_000_000,
  nodes: 64_000,
  exploration: 0.7,
  rankRewards: [1, 0.6, 0.3, 0],
  playout: "weighted",
  playoutTemperature: 20,
  endgameEmpty: 12,
} as const satisfies MctsSearchConfig;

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
  M1: candidateM1,
  M2: { ...candidateM1, iterations: 12_000, work: 6_600_000, nodes: 160_000 },
  MU: {
    ...candidateM1,
    exploration: 1,
    rankRewards: [1, 0, 0, 0],
    playout: "uniform",
    endgameEmpty: 0,
  },
} as const satisfies Record<string, CpuSearchConfig | DeepSearchConfig | MctsSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

export function chooseRatedCandidate(
  view: FourReversiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
): FourReversiAction | null {
  const config = ratedCandidates[candidate];
  if (config.shape === "deep")
    return chooseGuardedDeep(view, seat, config, candidate, random).action;
  if (config.shape === "mcts")
    return chooseGuardedMcts(view, seat, config, candidate, random).action;
  return chooseWithConfig(view, seat, config, random);
}

function reportMismatch(view: FourReversiView, candidate: string) {
  console.error("レート戦の CPU の速い進め方が規則とずれました", candidate, view.moveCount);
}

function chooseFallback(view: FourReversiView, seat: Seat, random: () => number): DeepChoice {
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
    reportMismatch(view, candidate);
    if (choice.action) return choice;
    const action = chooseWithConfig(view, seat, ratedCandidates.D, random);
    return { ...choice, action };
  }
  return chooseFallback(view, seat, random);
}

export function chooseGuardedMcts(
  view: FourReversiView,
  seat: Seat,
  config: MctsSearchConfig,
  candidate: string,
  random: () => number,
): MctsChoice {
  if (view.mode === "doubles")
    return { ...chooseFallback(view, seat, random), iterations: 0, nodes: 0 };
  const choice = chooseMctsWithWork(view, seat, config, random);
  const action = choice.action;
  if (
    !choice.mismatch &&
    (!action || view.legalMoves.some(({ x, y }) => x === action.x && y === action.y))
  )
    return choice;
  reportMismatch(view, candidate);
  return { ...choice, action: chooseFallback(view, seat, random).action, mismatch: true };
}
