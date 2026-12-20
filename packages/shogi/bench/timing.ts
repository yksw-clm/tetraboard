import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import { shogi } from "../src/index.ts";
import { readWork } from "../src/work.ts";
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

const initial = shogi.initialState(shogi.defaultSettings, 2);
const start = shogi.apply(initial, { type: "started", at: 0, sides: ["south", "north"] });
corpus.push({ view: shogi.view(start, { kind: "seat", seat: 0 }), seat: 0 });

const targetPlies = [12, 30, 55, 85, 125, 190, 260, 360];
for (const [index, target] of targetPlies.entries()) {
  if (quick && index >= 2) break;
  let widest: (typeof corpus)[number] | undefined;
  let mostDrops: (typeof corpus)[number] | undefined;
  let checked: (typeof corpus)[number] | undefined;
  let sampled: (typeof corpus)[number] | undefined;
  let last: (typeof corpus)[number] | undefined;
  let dropCount = 0;
  for (const turn of play(99 + index, () => (index % 3 === 0 ? 0 : 1))) {
    if (turn.view.moveNumber === target) sampled = turn;
    if (!widest || turn.view.legalActions.length > widest.view.legalActions.length) widest = turn;
    const held =
      Object.values(turn.view.hands.south).reduce((a, b) => a + b, 0) +
      Object.values(turn.view.hands.north).reduce((a, b) => a + b, 0);
    if (held > dropCount) {
      mostDrops = turn;
      dropCount = held;
    }
    if (turn.view.turn && turn.view.checks[turn.view.turn]) checked = turn;
    last = turn;
  }
  for (const turn of new Set([sampled ?? last, widest, mostDrops, checked, last])) {
    if (turn) corpus.push(turn);
  }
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
    const depthCounts = [1, 2, 3, 4].map(
      (depth) => searched.filter(({ search }) => search.depth === depth).length,
    );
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
          budgetStops: searched.filter(({ search }) => search.stopped === "work").length,
          declarations: positions.filter(({ search }) => search.shortcut === "declaration").length,
          depthCounts: Object.fromEntries(depthCounts.map((count, index) => [index + 1, count])),
          depthCompletionRates: Object.fromEntries(
            depthCounts.map((_, index) => [
              index + 1,
              searched.length === 0
                ? null
                : depthCounts.slice(index).reduce((sum, count) => sum + count, 0) / searched.length,
            ]),
          ),
        },
      }),
    );
  }
}

if (heap && gc) {
  for (const level of [1, 2, 3] as const) {
    let maxHeapGrowthBytes = 0;
    let maxWork = 0;
    const depthCounts = Array<number>(5).fill(0);
    for (const { view, seat } of corpus) {
      gc();
      const before = process.memoryUsage();
      chooseCpuAction(view, seat, level, () => 0);
      const after = process.memoryUsage();
      maxHeapGrowthBytes = Math.max(maxHeapGrowthBytes, after.heapUsed - before.heapUsed);
      maxWork = Math.max(maxWork, readWork());
      const search = readSearchProgress();
      if (search.shortcut === null) depthCounts[search.depth]!++;
    }
    console.log(
      JSON.stringify({ level, positions: corpus.length, maxHeapGrowthBytes, maxWork, depthCounts }),
    );
  }
} else if (chromiumTiming) {
  // Playwright は apps/web が使っている版を使う。
  const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
  const { chromium } = requireWeb(
    "playwright",
  ) as typeof import("../../../apps/web/node_modules/playwright/index.js");
  const directory = mkdtempSync(join(tmpdir(), "shogi-timing-"));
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
