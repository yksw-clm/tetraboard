import { seededRandom } from "@tetraboard/game-core";
import { readWork } from "../src/engine/work.ts";
import type { FourShogiView } from "../src/index.ts";
import { chooseBenchCandidate, type BenchCandidate } from "./candidates.ts";

export function choose(view: FourShogiView, seat: number, candidate: BenchCandidate, seed: number) {
  const result = chooseBenchCandidate(view, seat, candidate, seededRandom(seed));
  return {
    action: result.action,
    work: "work" in result ? result.work : readWork(),
    completedDepth: "completedDepth" in result ? result.completedDepth : null,
  };
}

export type TimingRequest = {
  view: FourShogiView;
  seat: number;
  candidate: BenchCandidate;
  seed: number;
  echo: ReturnType<typeof choose>;
};

export default {
  async fetch(request: Request): Promise<Response> {
    const { view, seat, candidate, seed, echo } = (await request.json()) as TimingRequest;
    return Response.json(
      new URL(request.url).pathname === "/echo" ? echo : choose(view, seat, candidate, seed),
    );
  },
};
