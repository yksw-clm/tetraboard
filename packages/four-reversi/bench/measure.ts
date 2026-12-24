import { seededRandom } from "@tetraboard/game-core";
import { chooseCpuAction, readSearchProgress, type CpuLevel } from "../src/cpu/choose.ts";
import { readWork } from "../src/work.ts";
import type { FourReversiView } from "../src/index.ts";

export function measureCpu(view: FourReversiView, seat: number, level: CpuLevel) {
  const endgame = view.board.filter((cell) => cell === null).length <= 8;
  return measureAction((random) => chooseCpuAction(view, seat, level, random)).map((sample) => ({
    ...sample,
    endgame,
  }));
}

type MeasuredSearch = ReturnType<typeof readSearchProgress> & {
  iterations?: number;
  nodes?: number;
};

export function measureAction(
  choose: (random: () => number) => unknown,
  readProgress: () => { work: number; search: MeasuredSearch } = () => ({
    work: readWork(),
    search: readSearchProgress(),
  }),
) {
  choose(seededRandom(0));
  return Array.from({ length: 5 }, (_, run) => {
    const random = seededRandom(run + 1);
    const start = performance.now();
    choose(random);
    const ms = performance.now() - start;
    return { ms, ...readProgress() };
  });
}

export type Measure = typeof measureCpu;
