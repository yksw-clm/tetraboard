import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { seededRandom } from "@tetraboard/game-core";
import { fourReversi, type FourReversiAction, type FourReversiState } from "../src/index.ts";
import { ratedCpu } from "../src/rated-cpu/index.ts";
import { colors } from "../src/turn.ts";
import type { TimingRequest } from "./workerd-entry.ts";

const args = process.argv.slice(2);
const usage = "workerd-timing <rated tier ID> [--moves <count>]";
if (args.includes("--help")) {
  console.log(usage);
  console.log(ratedCpu.tiers.map(({ id }) => id).join(", "));
  process.exit(0);
}
const [tierId, flag, count] = args;
const requestedMoves = Number(count ?? 30);
if (
  !tierId ||
  !ratedCpu.tiers.some(({ id }) => id === tierId) ||
  (args.length !== 1 && (args.length !== 3 || flag !== "--moves")) ||
  !Number.isSafeInteger(requestedMoves) ||
  requestedMoves < 1
)
  throw new Error(usage);

const plugin = realpathSync(
  new URL("../../../apps/realtime/node_modules/@cloudflare/vite-plugin", import.meta.url),
);
const requirePlugin = createRequire(join(plugin, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = requirePlugin("miniflare");
const directory = mkdtempSync(join(tmpdir(), "four-reversi-workerd-"));
try {
  const scriptPath = join(directory, "worker.mjs");
  execFileSync("bun", [
    "build",
    fileURLToPath(new URL("./workerd-entry.ts", import.meta.url)),
    "--target=browser",
    "--outfile",
    scriptPath,
  ]);
  const runtime = new Miniflare(
    convertV4MiniflareOptions({
      name: "four-reversi-bench",
      modules: true,
      modulesRoot: directory,
      scriptPath,
      compatibilityDate: "2026-12-01",
    }),
  );
  try {
    const base = await runtime.ready;
    const initial = fourReversi.initialState(
      { ...fourReversi.defaultSettings, mode: "singles" },
      4,
    );
    const started = fourReversi.apply(initial, { type: "started", at: 0, colors });
    const call = async (state: FourReversiState, seed: number) => {
      const seat = state.turn!;
      const view = fourReversi.view(state, { kind: "seat", seat });
      const payload: TimingRequest = { view, seat, tierId, seed };
      const body = JSON.stringify(payload);
      const start = performance.now();
      const response = await fetch(base, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!response.ok)
        throw new Error(`計測用 Worker の応答に失敗しました: ${await response.text()}`);
      const action = (await response.json()) as FourReversiAction | null;
      const ms = performance.now() - start;
      if (!action) throw new Error(`計測用 Worker が手を返しませんでした: ${state.moveCount}`);
      const decision = fourReversi.decide(state, seat, action, {
        now: 0,
        random: seededRandom(seed),
      });
      if (!decision.ok) throw new Error(`計測用 Worker が不正な手を返しました: ${decision.reason}`);
      return { ms, action, events: decision.events };
    };

    // 最初の 2 回は同じ局面と種にして、起動直後と 2 回目を比べる。
    const cold = await call(started, 0);
    const second = await call(started, 0);
    if (cold.action.x !== second.action.x || cold.action.y !== second.action.y)
      throw new Error("起動直後と 2 回目の着手が異なります");

    let state = started;
    const times = [];
    while (state.turn !== null && times.length < requestedMoves) {
      const sample = await call(state, times.length);
      times.push(sample.ms);
      state = sample.events.reduce(fourReversi.apply, state);
    }
    const totalMs = times.reduce((sum, ms) => sum + ms, 0);
    console.log(
      JSON.stringify({
        tierId,
        coldMs: cold.ms,
        secondMs: second.ms,
        requestedMoves,
        moves: times.length,
        totalMs,
        meanMs: totalMs / times.length,
        maxMs: Math.max(...times),
      }),
    );
  } finally {
    await runtime.dispose();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
