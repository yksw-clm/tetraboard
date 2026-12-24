import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { ShogiView } from "../src/rules.ts";
import { ratedCpu } from "../src/rated-cpu/index.ts";

export type TimingRequest = {
  view: ShogiView;
  seat: Seat;
  tierId: string;
  seed: number;
};

export default {
  async fetch(request: Request): Promise<Response> {
    const { view, seat, tierId, seed } = (await request.json()) as TimingRequest;
    return Response.json(ratedCpu.choose(view, seat, tierId, seededRandom(seed)));
  },
};
