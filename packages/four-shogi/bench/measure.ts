import { seededRandom } from "@tetraboard/game-core";
import { chooseCpuAction, type CpuLevel } from "../src/cpu/choose.ts";
import { readWork } from "../src/engine/work.ts";
import type { FourShogiView } from "../src/index.ts";

export function measureCpu(view: FourShogiView, seat: number, level: CpuLevel) {
  return measureAction((random) => chooseCpuAction(view, seat, level, random));
}

export function measureAction(choose: (random: () => number) => unknown) {
  choose(seededRandom(0));
  return Array.from({ length: 5 }, (_, run) => {
    const random = seededRandom(run + 1);
    const start = performance.now();
    choose(random);
    return { ms: performance.now() - start, work: readWork() };
  });
}

export type Measure = typeof measureCpu;
