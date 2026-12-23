import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig } from "../src/cpu/choose.ts";
import type { FourShogiView } from "../src/game.ts";
import { chooseGuardedDeep, ratedCandidates } from "../src/rated-cpu/index.ts";

export { ratedCandidates as benchCandidates };
export type BenchCandidate = keyof typeof ratedCandidates;

export function isBenchCandidate(name: string): name is BenchCandidate {
  return Object.hasOwn(ratedCandidates, name);
}

export function chooseBenchCandidate(
  view: FourShogiView,
  seat: Seat,
  candidate: BenchCandidate,
  random: () => number,
) {
  const config = ratedCandidates[candidate];
  return config.shape === "deep"
    ? chooseGuardedDeep(view, seat, config, candidate, random)
    : { action: chooseWithConfig(view, seat, config, random) };
}
