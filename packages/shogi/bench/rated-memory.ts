import { seededRandom } from "@tetraboard/game-core";
import { shogi, type ShogiEvent } from "../src/index.ts";
import record from "../test/fixtures/cpu-4.json" with { type: "json" };

const gc = globalThis.gc;
if (!gc) throw new Error("node --expose-gc で実行してください");

const initial = shogi.initialState(record.record.settings, 2);
const events = record.record.events as ShogiEvent[];
const opening = events.slice(0, 1).reduce(shogi.apply, initial);
// どの段も定跡を使わず、同じ局面を探索する。
const middle = events.slice(0, 41).reduce(shogi.apply, initial);
const seat = middle.turn === "south" ? 0 : 1;
const view = shogi.view(middle, { kind: "seat", seat });
const openingView = shogi.view(opening, { kind: "seat", seat: 0 });

const measure = () => {
  gc();
  gc();
  const { heapUsed, arrayBuffers, external } = process.memoryUsage();
  return { heapUsed, arrayBuffers, external };
};

let previous = measure();
console.log(JSON.stringify({ stage: "before-import", ...previous }));

function report(stage: string) {
  const current = measure();
  const delta = {
    heapUsed: current.heapUsed - previous.heapUsed,
    arrayBuffers: current.arrayBuffers - previous.arrayBuffers,
    external: current.external - previous.external,
  };
  console.log(JSON.stringify({ stage, ...current, delta }));
  previous = current;
}

const { chooseRatedCandidate, evaluate, ratedCandidates } =
  await import("../src/rated-cpu/index.ts");
report("after-import");

const openingChoice = chooseRatedCandidate(openingView, 0, "A", seededRandom(130));
if (!openingChoice.action || openingChoice.depth !== 0)
  throw new Error("初手で定跡を使いませんでした");
report("after-book");

const { SearchPosition } = await import("../src/cpu/position.ts");
evaluate(new SearchPosition(view));
report("after-weights");

for (const tier of Object.keys(ratedCandidates) as (keyof typeof ratedCandidates)[]) {
  const choice = chooseRatedCandidate(view, seat, tier, seededRandom(130));
  if (!choice.action || choice.depth < 1) throw new Error(`${tier} が探索しませんでした`);
  report(`after-search-${tier}`);
}

const { weightData } = await import("../src/rated-cpu/weight-data.ts");
const { bookData } = await import("../src/rated-cpu/book-data.ts");
console.log(
  JSON.stringify({
    decodedWeightsBytes: Buffer.byteLength(weightData, "base64"),
    decodedBookBytes: Buffer.byteLength(bookData, "base64"),
  }),
);
