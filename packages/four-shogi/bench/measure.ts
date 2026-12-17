import { seededRandom } from "@tetraboard/game-core";
import { chooseCpuAction, type CpuLevel } from "../src/cpu/choose.ts";
import { readWork } from "../src/engine/work.ts";
import type { FourShogiView } from "../src/index.ts";

export function measureCpu(view: FourShogiView, seat: number, level: CpuLevel) {
  chooseCpuAction(view, seat, level, seededRandom(0));
  return Array.from({ length: 5 }, (_, run) => {
    const random = seededRandom(run + 1);
    const start = performance.now();
    chooseCpuAction(view, seat, level, random);
    return { ms: performance.now() - start, work: readWork() };
  });
}

export type Measure = typeof measureCpu;
