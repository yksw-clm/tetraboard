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
    const result = choose(random);
    const ms = performance.now() - start;
    const work =
      result && typeof result === "object" && "work" in result
        ? (result as { work: number }).work
        : readWork();
    const depth =
      result && typeof result === "object" && "completedDepth" in result
        ? (result as { completedDepth: number }).completedDepth
        : undefined;
    return { ms, work, depth };
  });
}

export type Measure = typeof measureCpu;

export type Measurement = ReturnType<typeof measureAction>[number];

export function summarizeMeasurements(measurements: readonly Measurement[]) {
  const completedDepth: Record<number, number> = {};
  for (const { depth } of measurements)
    if (depth !== undefined) completedDepth[depth] = (completedDepth[depth] ?? 0) + 1;
  const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
  const work = measurements.map((sample) => sample.work);
  return {
    meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
    p95Ms: times[Math.ceil(times.length * 0.95) - 1]!,
    maxMs: times.at(-1)!,
    meanWork: work.reduce((sum, value) => sum + value, 0) / work.length,
    ...(Object.keys(completedDepth).length ? { completedDepth } : {}),
    maxWork: Math.max(...work),
  };
}
