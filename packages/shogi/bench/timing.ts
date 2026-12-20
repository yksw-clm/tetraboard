import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { deserialize } from "node:v8";
import { buildCorpus } from "./corpus.ts";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import { readWork } from "../src/work.ts";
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
const { corpus, summary } = buildCorpus(args.includes("--quick"));
console.error(JSON.stringify({ corpus: summary }));

async function benchmark(
  measure: (...args: Parameters<Measure>) => ReturnType<Measure> | Promise<ReturnType<Measure>>,
) {
  for (const level of [1, 2, 3] as const) {
    const measurements: ReturnType<Measure> = [];
    const positions: ReturnType<Measure> = [];
    for (const entry of corpus) {
      const { view, seat } = deserialize(entry) as { view: Parameters<Measure>[0]; seat: number };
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
    for (const entry of corpus) {
      const { view, seat } = deserialize(entry) as { view: Parameters<Measure>[0]; seat: number };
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
