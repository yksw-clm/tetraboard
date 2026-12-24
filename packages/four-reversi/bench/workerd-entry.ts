import { seededRandom, type Seat } from "@tetraboard/game-core";
import type { FourReversiView } from "../src/game.ts";
import { ratedCpu } from "../src/rated-cpu/index.ts";

export type TimingRequest = {
  view: FourReversiView;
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
