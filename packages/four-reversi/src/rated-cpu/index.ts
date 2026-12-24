import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig, type CpuSearchConfig } from "../cpu/choose.ts";
import { chooseMctsWithWork, type MctsChoice, type MctsSearchConfig } from "../cpu/mcts.ts";
import type { FourReversiAction, FourReversiView } from "../game.ts";
import { readWork } from "../work.ts";

import { ratedCpuRatings } from "./ratings.ts";

function mctsConfig(iterations: number): MctsSearchConfig {
  return {
    shape: "mcts",
    iterations,
    work: iterations * 5_000,
    nodes: Math.max(4096, iterations * 16),
    exploration: 0.7,
    rankRewards: [1, 0.6, 0.3, 0],
    playout: "weighted",
    playoutTemperature: 20,
  };
}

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
  C3: {
    shape: "maxn",
    depth: 2,
    rootWidth: 10,
    width: Infinity,
    work: 40_000,
    endgameEmpty: 0,
    margin: 80,
    temperature: 25,
  },
  B3: {
    shape: "shallow",
    depth: 1,
    rootWidth: Infinity,
    width: 0,
    work: Infinity,
    endgameEmpty: 0,
    margin: 20,
    temperature: 5,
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
  M6: mctsConfig(160),
  M7: mctsConfig(450),
} as const satisfies Record<string, CpuSearchConfig | MctsSearchConfig>;

export type RatedCandidate = keyof typeof ratedCandidates;

export function chooseRatedCandidate(
  view: FourReversiView,
  seat: Seat,
  candidate: RatedCandidate,
  random: () => number,
): FourReversiAction | null {
  const config = ratedCandidates[candidate];
  if (config.shape === "mcts")
    return chooseGuardedMcts(view, seat, config, candidate, random).action;
  return chooseWithConfig(view, seat, config, random);
}

function reportMismatch(view: FourReversiView, candidate: string) {
  console.error("レート戦の CPU の速い進め方が規則とずれました", candidate, view.moveCount);
}

export function chooseGuardedMcts(
  view: FourReversiView,
  seat: Seat,
  config: MctsSearchConfig,
  candidate: string,
  random: () => number,
): MctsChoice {
  if (view.mode === "doubles") {
    const action = chooseWithConfig(view, seat, ratedCandidates.D, random);
    return { action, work: readWork(), iterations: 0, nodes: 0, shortcut: null, mismatch: false };
  }
  const choice = chooseMctsWithWork(view, seat, config, random);
  const action = choice.action;
  if (
    !choice.mismatch &&
    (!action || view.legalMoves.some(({ x, y }) => x === action.x && y === action.y))
  )
    return choice;
  reportMismatch(view, candidate);
  return {
    ...choice,
    action: chooseWithConfig(view, seat, ratedCandidates.D, random),
    mismatch: true,
  };
}

const candidates = [
  { id: "four-reversi-rated-1-v1", candidate: "A" },
  { id: "four-reversi-rated-2-v1", candidate: "B" },
  { id: "four-reversi-rated-3-v1", candidate: "C3" },
  { id: "four-reversi-rated-4-v1", candidate: "B3" },
  { id: "four-reversi-rated-5-v1", candidate: "D" },
  { id: "four-reversi-rated-6-v1", candidate: "M6" },
  { id: "four-reversi-rated-7-v1", candidate: "M7" },
] as const satisfies readonly { id: string; candidate: RatedCandidate }[];

export const ratedCpu = {
  tiers: candidates.map(({ id }) => ({ id, rating: ratedCpuRatings[id]! })),
  choose(view: FourReversiView, seat: Seat, tierId: string, random: () => number) {
    const tier = candidates.find(({ id }) => id === tierId);
    if (!tier) throw new Error(`レート戦の CPU の段がありません: ${tierId}`);
    return chooseRatedCandidate(view, seat, tier.candidate, random);
  },
};
