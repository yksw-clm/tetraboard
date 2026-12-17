import { fork } from "node:child_process";
import { availableParallelism } from "node:os";
import { fileURLToPath } from "node:url";
import { seededRandom } from "@tetraboard/game-core";
import { fourShogi, type FourShogiEvent } from "../src/index.ts";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { sides } from "../src/engine/types.ts";

// ルームで人間がいなくなったあと、CPU だけで終局までに何手かかるかを測る（ADR 0014）。
// 人間の代わりの 1 席は Lv1 で指し、脱落したあとは CPU の 3 席だけで進める。手数の上限は付けず、
// 安全のための上限（cap）に届いた局は「終わらなかった」として数える。

type Result = {
  moves: number;
  movesAfterHuman: number | null;
  reason: string;
  eventsBytes: number;
  events: number;
};

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("length [cpu-level] [games] [start-seed] [parallel] [on|off] [cap]");
  process.exit(0);
}
const [
  levelArg = "1",
  countArg = "40",
  seedArg = "1",
  parallelArg = String(availableParallelism()),
  attackArg = "on",
  capArg = "5000",
] = args;
const level = Number(levelArg) as CpuLevel;
const [count, startSeed, parallel, cap] = [countArg, seedArg, parallelArg, capArg].map(Number) as [
  number,
  number,
  number,
  number,
];
if (![1, 2, 3].includes(level) || (attackArg !== "on" && attackArg !== "off"))
  throw new Error("Invalid length arguments. Use --help.");

function run(seed: number): Result {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const human = seed % 4;
  let state = fourShogi.apply(
    fourShogi.initialState(
      {
        ...fourShogi.defaultSettings,
        mode: "singles",
        threePlayerAttackProhibited: attackArg === "on",
      },
      4,
    ),
    { type: "started", at: 0, sides },
  );
  const events: FourShogiEvent[] = [{ type: "started", at: 0, sides }];
  let humanOutAt: number | null = null;
  while (state.status === "playing" && state.moveNumber < cap) {
    if (humanOutAt === null && state.eliminations.some(({ side }) => side === sides[human]))
      humanOutAt = state.moveNumber;
    const seat = sides.indexOf(state.turn);
    const view = fourShogi.view(state, { kind: "seat", seat });
    const action = fourShogi.cpu!.choose(view, seat, seat === human ? 1 : level, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveNumber}`);
    const decision = fourShogi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveNumber}: ${decision.reason}`);
    events.push(...decision.events);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  if (humanOutAt === null && state.eliminations.some(({ side }) => side === sides[human]))
    humanOutAt = state.moveNumber;
  return {
    moves: state.moveNumber,
    movesAfterHuman: humanOutAt === null ? null : state.moveNumber - humanOutAt,
    reason: state.result === null ? "unfinished" : state.result.reason,
    eventsBytes: JSON.stringify(events).length,
    events: events.length,
  };
}

function quantiles(values: readonly number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))];
  return sorted.length === 0
    ? null
    : { p50: at(0.5), p90: at(0.9), p99: at(0.99), max: sorted.at(-1) };
}

const workers = Math.min(parallel, count);
if (args[6] === "--worker") {
  const results: Result[] = [];
  for (let index = Number(args[7]); index < count; index += workers)
    results.push(run(startSeed + index));
  process.send!(results);
  process.disconnect!();
} else {
  const groups = await Promise.all(
    Array.from(
      { length: workers },
      (_, index) =>
        new Promise<Result[]>((resolve, reject) => {
          const child = fork(fileURLToPath(import.meta.url), [
            levelArg,
            countArg,
            seedArg,
            parallelArg,
            attackArg,
            capArg,
            "--worker",
            String(index),
          ]);
          let results: Result[] | undefined;
          child.on("message", (data) => {
            results = data as Result[];
          });
          child.on("error", reject);
          child.on("exit", (code, signal) => {
            if (code === 0 && results) resolve(results);
            else reject(new Error(`Length worker ${index} exited: ${code ?? signal}`));
          });
        }),
    ),
  );
  const results = groups.flat();
  const reasons: Record<string, number> = {};
  for (const { reason } of results) reasons[reason] = (reasons[reason] ?? 0) + 1;
  console.log(
    JSON.stringify(
      {
        cpuLevel: level,
        humanProxyLevel: 1,
        games: count,
        startSeed,
        threePlayerAttackProhibited: attackArg === "on",
        cap,
        reasons,
        humanEliminated: results.filter((r) => r.movesAfterHuman !== null).length,
        moves: quantiles(results.map((r) => r.moves)),
        movesAfterHuman: quantiles(
          results.flatMap((r) => (r.movesAfterHuman === null ? [] : [r.movesAfterHuman])),
        ),
        events: quantiles(results.map((r) => r.events)),
        eventsBytes: quantiles(results.map((r) => r.eventsBytes)),
      },
      null,
      2,
    ),
  );
}
