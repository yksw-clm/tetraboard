import { fourShogi } from "../src/index.ts";
import {
  chooseRatedCandidate,
  ratedCandidates,
  type RatedCandidate,
} from "../src/rated-cpu/index.ts";
import { heavyCpuPosition } from "../test/cpu-helpers.ts";
import { playWithCpu } from "./game.ts";
import { measureAction } from "./measure.ts";

const args = process.argv.slice(2);
if (args.some((arg) => arg !== "--rated" && arg !== "--quick"))
  throw new Error("timing --rated [--quick]");
const quick = args.includes("--quick");
const corpus: { view: ReturnType<typeof fourShogi.view>; seat: number }[] = [];

function collect(
  seed: number,
  plies: readonly number[],
  candidateFor: (seat: number) => RatedCandidate,
) {
  const turns = playWithCpu("singles", true, seed, plies.at(-1)! + 1, (view, seat, random) =>
    chooseRatedCandidate(view, seat, candidateFor(seat), random),
  );
  for (const turn of turns) {
    if (plies.includes(turn.view.moveNumber)) corpus.push(turn);
    if (turn.view.moveNumber === plies.at(-1)) break;
  }
}

for (const seed of quick ? [99] : [99, 101, 105, 107, 109, 113, 115, 117]) {
  collect(seed, quick ? [5, 35] : [5, 35, 70, 100, 150, 200], () => "A");
}
for (const seed of quick ? [1038] : [1038, 1043, 1006, 1002]) {
  collect(seed, quick ? [48] : [48, 64, 80, 96, 112, 128, 140], (seat) =>
    seat === seed % 4 ? "D" : seat === (seed + 1) % 4 ? "E" : "A",
  );
}
const heavy = fourShogi.view(heavyCpuPosition(), { kind: "seat", seat: 2 });
corpus.push({ view: heavy, seat: 2 });

for (const candidate of Object.keys(ratedCandidates) as RatedCandidate[]) {
  const measurements = corpus.flatMap(({ view, seat }) =>
    measureAction((random) => chooseRatedCandidate(view, seat, candidate, random)),
  );
  const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
  const work = measurements.map((sample) => sample.work);
  console.log(
    JSON.stringify({
      candidate,
      positions: corpus.length,
      samples: times.length,
      meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
      p95Ms: times[Math.ceil(times.length * 0.95) - 1],
      maxMs: times.at(-1),
      meanWork: work.reduce((sum, value) => sum + value, 0) / work.length,
      maxWork: Math.max(...work),
    }),
  );
}
