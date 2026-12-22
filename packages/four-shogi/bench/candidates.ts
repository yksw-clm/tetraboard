import type { Seat } from "@tetraboard/game-core";
import { chooseWithConfig } from "../src/cpu/choose.ts";
import type { DeepSearchConfig } from "../src/cpu/deep.ts";
import type { FourShogiView } from "../src/game.ts";
import { chooseGuardedDeep, ratedCandidates } from "../src/rated-cpu/index.ts";

const base = ratedCandidates.F;
const combined = { ...base, evalOrdering: 3, quiescence: 4, history: true };
const extraWork = 4_300_000;
const brs = { ...combined, strategy: "brs" } as const;
const { evalOrdering: _evalOrdering, ...brsWithoutEvalOrdering } = brs;
const focused = { ...brs, brsFocus: true };

const experiments = {
  G0: { ...base, work: extraWork },
  G1: { ...base, evalOrdering: 3 },
  G2: { ...base, quiescence: 4 },
  G3: { ...base, history: true },
  G4: combined,
  G5: { ...combined, work: extraWork },
  G6: brs,
  G7: brsWithoutEvalOrdering,
  G8: { ...brs, width: 4 },
  G9: focused,
  G10: { ...brsWithoutEvalOrdering, brsFocus: true },
  G11: { ...focused, quiescence: undefined },
  G12: { ...focused, history: undefined },
  G13: { ...focused, width: 8 },
  G14: { ...focused, evalOrdering: 2 },
  G15: { ...focused, quiescence: undefined, history: undefined },
} satisfies Record<string, DeepSearchConfig>;

export const benchCandidates = { ...ratedCandidates, ...experiments };
export type BenchCandidate = keyof typeof benchCandidates;

export function isBenchCandidate(name: string): name is BenchCandidate {
  return Object.hasOwn(benchCandidates, name);
}

export function chooseBenchCandidate(
  view: FourShogiView,
  seat: Seat,
  candidate: BenchCandidate,
  random: () => number,
) {
  const config = benchCandidates[candidate];
  return config.shape === "deep"
    ? chooseGuardedDeep(view, seat, config, candidate, random)
    : { action: chooseWithConfig(view, seat, config, random) };
}
