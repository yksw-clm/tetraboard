import { ratedQueueSettings } from "../../rating/src/public.ts";
import { seededRandom } from "@tetraboard/game-core";
import { shogi } from "../src/index.ts";
import {
  chooseRatedCandidate,
  ratedCandidates,
  type RatedCandidate,
} from "../src/rated-cpu/index.ts";
import { samplesPerPosition } from "./measure.ts";
import type { Turn } from "./game.ts";

const positions = 50;
const corpus: Turn[] = [];
// A 対 B の 2 局を先後交代で指し、各棋譜から等間隔に採る。
for (let game = 0; game < 2; game++) {
  const random = seededRandom(130 + game);
  const context = { now: 0, random };
  const turns: Turn[] = [];
  let state = shogi.apply(shogi.initialState(ratedQueueSettings.shogi.settings, 2), {
    type: "started",
    at: 0,
    sides: ["south", "north"],
  });
  while (state.status === "playing") {
    const seat = state.turn === "south" ? 0 : 1;
    const view = shogi.view(state, { kind: "seat", seat });
    turns.push({ view, seat });
    const { action } = chooseRatedCandidate(view, seat, seat === game ? "A" : "B", random);
    if (!action) throw new Error("手がありません");
    const decision = shogi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(shogi.apply, state);
  }
  const count = positions / 2;
  if (turns.length < count) throw new Error("計測に必要な局面が足りません");
  for (let i = 0; i < count; i++) {
    corpus.push(turns[Math.floor((i * (turns.length - 1)) / (count - 1))]!);
  }
}

for (const tier of Object.keys(ratedCandidates) as RatedCandidate[]) {
  const times: number[] = [];
  let totalWork = 0;
  let maxWork = 0;
  for (const [index, { view, seat }] of corpus.entries()) {
    chooseRatedCandidate(view, seat, tier, seededRandom(index));
    for (let sample = 0; sample < samplesPerPosition; sample++) {
      const random = seededRandom(index);
      const start = performance.now();
      const { work } = chooseRatedCandidate(view, seat, tier, random);
      times.push(performance.now() - start);
      totalWork += work;
      maxWork = Math.max(maxWork, work);
    }
  }
  times.sort((a, b) => a - b);
  console.log(
    JSON.stringify({
      tier,
      positions: corpus.length,
      samples: times.length,
      meanMs: times.reduce((sum, ms) => sum + ms, 0) / times.length,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      maxMs: times.at(-1),
      meanWork: totalWork / times.length,
      maxWork,
    }),
  );
}
