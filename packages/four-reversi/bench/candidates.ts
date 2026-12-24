import type { Seat } from "@tetraboard/game-core";
import { chooseCpuAction } from "../src/cpu/choose.ts";
import type { FourReversiAction, FourReversiView } from "../src/game.ts";
import { chooseRatedCandidate, ratedCandidates } from "../src/rated-cpu/index.ts";
import { resetWork, stopCountingWork } from "../src/work.ts";
import { chooseGuardedDeep, chooseGuardedMcts } from "../src/rated-cpu/index.ts";
import { experiments } from "./experiments.ts";

export const benchCandidates = {
  ...ratedCandidates,
  ...experiments,
  L1: 1,
  L2: 2,
  L3: 3,
  R: 0,
} as const;
export type BenchCandidate = keyof typeof benchCandidates;

export function isBenchCandidate(name: string): name is BenchCandidate {
  return Object.hasOwn(benchCandidates, name);
}

export function chooseBenchCandidate(
  name: BenchCandidate,
  view: FourReversiView,
  seat: Seat,
  random: () => number,
): FourReversiAction | null {
  switch (name) {
    case "L1":
    case "L2":
    case "L3":
      return chooseCpuAction(view, seat, benchCandidates[name], random);
    case "R": {
      resetWork();
      stopCountingWork();
      if (view.turn !== seat || view.legalMoves.length === 0) return null;
      const move = view.legalMoves[Math.floor(random() * view.legalMoves.length)]!;
      return { type: "place", ...move };
    }
    default:
      if (Object.hasOwn(experiments, name)) {
        const config = experiments[name]!;
        return config.shape === "mcts"
          ? chooseGuardedMcts(view, seat, config, name, random).action
          : chooseGuardedDeep(view, seat, config, name, random).action;
      }
      return chooseRatedCandidate(view, seat, name as keyof typeof ratedCandidates, random);
  }
}
