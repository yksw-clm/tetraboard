import { seededRandom } from "@tetraboard/game-core";
import { chooseCpuAction, readSearchProgress, type CpuLevel } from "../src/cpu/choose.ts";
import { readWork } from "../src/work.ts";
import type { ShogiView } from "../src/index.ts";

export const samplesPerPosition = 5;

export function measureCpu(view: ShogiView, seat: number, level: CpuLevel) {
  chooseCpuAction(view, seat, level, seededRandom(0));
  return Array.from({ length: samplesPerPosition }, (_, run) => {
    const random = seededRandom(run + 1);
    const start = performance.now();
    chooseCpuAction(view, seat, level, random);
    const ms = performance.now() - start;
    return { ms, work: readWork(), search: readSearchProgress() };
  });
}

export type Measure = typeof measureCpu;
