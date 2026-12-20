import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseCpuAction } from "../src/cpu/choose.ts";
import { play } from "./game.ts";
import { measureCpu, type Measure } from "./measure.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("timing [--quick] [--chromium | --heap (Node.js --expose-gc)]");
  process.exit(0);
}
if (args.some((arg) => !["--quick", "--chromium", "--heap"].includes(arg)))
  throw new Error("Unknown timing option");
const heap = args.includes("--heap");
const chromiumTiming = args.includes("--chromium");
const gc = globalThis.gc;
if (heap && (chromiumTiming || !gc)) {
  throw new Error("--heap requires Node.js --expose-gc and cannot be combined with --chromium");
}
const quick = args.includes("--quick");
const corpus: Array<{ view: Parameters<Measure>[0]; seat: number }> = [];

for (const [index, seed] of (quick
  ? [99, 101, 105, 107]
  : [99, 101, 105, 107, 109, 113, 115, 117, 1038, 1043, 1006, 1002]
).entries()) {
  const plies = quick ? [0, 18, 43, 50] : [0, 7, 18, 27, 36, 43, 46, 53];
  let widest: (typeof corpus)[number] | undefined;
  for (const turn of play(seed, () => (index < 4 ? 0 : index < 8 ? 1 : 2))) {
    if (plies.includes(turn.view.moveCount)) corpus.push(turn);
    if (!widest || turn.view.legalMoves.length > widest.view.legalMoves.length) widest = turn;
  }
  if (widest && !corpus.includes(widest)) corpus.push(widest);
}

async function benchmark(
  measure: (...args: Parameters<Measure>) => ReturnType<Measure> | Promise<ReturnType<Measure>>,
) {
  for (const level of [1, 2, 3] as const) {
    const measurements: ReturnType<Measure> = [];
    const positions: ReturnType<Measure> = [];
    for (const { view, seat } of corpus) {
      const samples = await measure(view, seat, level);
      measurements.push(...samples);
      positions.push(samples[0]!);
    }
    const searched = positions.filter(({ search }) => search.shortcut === null);
    const endgame = searched.filter((position) => position.endgame);
    const depthCounts = [1, 2, 3, 4, 5, 6].map(
      (depth) =>
        searched.filter(
          ({ search }) => Math.max(search.depth, search.endgame === "complete" ? 6 : 0) === depth,
        ).length,
    );
    const endgamesCompleted = endgame.filter(({ search }) => search.endgame === "complete").length;
    const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
    const work = measurements.map((sample) => sample.work);
    console.log(
      JSON.stringify({
        level,
        positions: corpus.length,
        samples: times.length,
        meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
        p95Ms: times[Math.ceil(times.length * 0.95) - 1],
        maxMs: times.at(-1),
        meanWork: work.reduce((sum, value) => sum + value, 0) / work.length,
        maxWork: work.reduce((max, value) => Math.max(max, value), 0),
        search: {
          positions: searched.length,
          forced: positions.filter(({ search }) => search.shortcut === "forced").length,
          immediateWins: positions.filter(({ search }) => search.shortcut === "immediate_win")
            .length,
          depthCounts: Object.fromEntries(depthCounts.map((count, index) => [index + 1, count])),
          depthCompletionRates: Object.fromEntries(
            depthCounts.map((_, index) => [
              index + 1,
              searched.length === 0
                ? null
                : depthCounts.slice(index).reduce((sum, count) => sum + count, 0) / searched.length,
            ]),
          ),
          ...(level === 3 && {
            endgame: {
              positions: endgame.length,
              completed: endgamesCompleted,
              completionRate: endgame.length === 0 ? null : endgamesCompleted / endgame.length,
            },
          }),
        },
      }),
    );
  }
}

if (heap && gc) {
  let maxHeapGrowthBytes = 0;
  for (const { view, seat } of corpus) {
    gc();
    const before = process.memoryUsage().heapUsed;
    chooseCpuAction(view, seat, 3, () => 0);
    maxHeapGrowthBytes = Math.max(maxHeapGrowthBytes, process.memoryUsage().heapUsed - before);
  }
  console.log(JSON.stringify({ level: 3, positions: corpus.length, maxHeapGrowthBytes }));
} else if (chromiumTiming) {
  // Playwright は apps/web が使っている版を使う。
  const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
  const { chromium } = requireWeb(
    "playwright",
  ) as typeof import("../../../apps/web/node_modules/playwright/index.js");
  const directory = mkdtempSync(join(tmpdir(), "reversi-timing-"));
  try {
    const bundle = join(directory, "browser.js");
    execFileSync("bun", [
      "build",
      fileURLToPath(new URL("./browser.ts", import.meta.url)),
      "--target=browser",
      "--format=iife",
      "--outfile",
      bundle,
    ]);
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const cdp = await page.context().newCDPSession(page);
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
      await page.addScriptTag({ path: bundle });
      await benchmark((...input) =>
        page.evaluate((values) => {
          const runtime = globalThis as typeof globalThis & { measureCpu: Measure };
          return runtime.measureCpu(...values);
        }, input),
      );
    } finally {
      await browser.close();
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
} else {
  await benchmark(measureCpu);
}
