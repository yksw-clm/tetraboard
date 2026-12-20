import { seededRandom } from "@tetraboard/game-core";
import { chooseCpuAction, readSearchProgress, type CpuLevel } from "../src/cpu/choose.ts";
import { activeSeats } from "../src/index.ts";
import { readWork } from "../src/work.ts";
import type { FourGomokuView } from "../src/index.ts";

export function measureCpu(view: FourGomokuView, seat: number, level: CpuLevel) {
  const seats = activeSeats(view).length;
  chooseCpuAction(view, seat, level, seededRandom(0));
  return Array.from({ length: 5 }, (_, run) => {
    const random = seededRandom(run + 1);
    const start = performance.now();
    chooseCpuAction(view, seat, level, random);
    const ms = performance.now() - start;
    return { ms, seats, work: readWork(), search: readSearchProgress() };
  });
}

export type Measure = typeof measureCpu;
