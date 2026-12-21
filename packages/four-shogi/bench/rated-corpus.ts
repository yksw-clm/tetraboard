import { fourShogi } from "../src/index.ts";
import { heavyCpuPosition } from "../test/cpu-helpers.ts";
import { chooseBenchCandidate, type BenchCandidate } from "./candidates.ts";
import { playWithCpu } from "./game.ts";

export function ratedCorpus(quick: boolean) {
  const corpus: { view: ReturnType<typeof fourShogi.view>; seat: number }[] = [];

  function collect(
    seed: number,
    plies: readonly number[],
    candidateFor: (seat: number) => BenchCandidate,
  ) {
    const turns = playWithCpu(
      "singles",
      true,
      seed,
      plies.at(-1)! + 1,
      (view, seat, random) => chooseBenchCandidate(view, seat, candidateFor(seat), random).action,
    );
    for (const turn of turns) {
      if (plies.includes(turn.view.moveNumber)) corpus.push(turn);
      if (turn.view.moveNumber === plies.at(-1)) break;
    }
  }

  for (const seed of quick ? [99] : [99, 101, 105, 107, 109, 113, 115, 117]) {
    collect(seed, quick ? [5, 35] : [5, 35, 70, 100, 150, 200], () => "A");
  }
  for (const seed of quick ? [1038] : [1038, 1043, 1006, 1002]) {
    collect(seed, quick ? [48] : [48, 64, 80, 96, 112, 128, 140], (seat) =>
      seat === seed % 4 || seat === (seed + 1) % 4 ? "D" : "A",
    );
  }
  const heavy = fourShogi.view(heavyCpuPosition(), { kind: "seat", seat: 2 });
  corpus.push({ view: heavy, seat: 2 });

  return corpus;
}
