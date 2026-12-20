import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import { readWork } from "../src/work.ts";
import { buildCorpus } from "./corpus.ts";
import type { Turn } from "./game.ts";
import { measureCpu, samplesPerPosition, type Measure } from "./measure.ts";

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
    const times = new Float64Array(corpus.length * samplesPerPosition);
    const depthCounts = [0, 0, 0, 0];
    const shortcuts = { forced: 0, immediate_win: 0, declaration: 0 };
    let sampleCount = 0;
    let searched = 0;
    let budgetStops = 0;
    let totalWork = 0;
    let maxWork = 0;
    for (const entry of corpus) {
      const { view, seat } = JSON.parse(entry.toString()) as Turn;
      const measurement = measure(view, seat, level);
      const samples = Array.isArray(measurement) ? measurement : await measurement;
      for (const { ms, work } of samples) {
        times[sampleCount++] = ms;
        totalWork += work;
        maxWork = Math.max(maxWork, work);
      }
      const { search } = samples[0]!;
      if (search.shortcut === null) {
        searched++;
        depthCounts[search.depth - 1]!++;
        if (search.stopped === "work") budgetStops++;
      } else {
        shortcuts[search.shortcut]++;
      }
    }
    times.sort();

    console.log(
      JSON.stringify({
        level,
        positions: corpus.length,
        samples: times.length,
        meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
        p95Ms: times[Math.ceil(times.length * 0.95) - 1],
        maxMs: times.at(-1),
        meanWork: totalWork / sampleCount,
        maxWork,
        search: {
          positions: searched,
          forced: shortcuts.forced,
          immediateWins: shortcuts.immediate_win,
          budgetStops,
          declarations: shortcuts.declaration,
          depthCounts: Object.fromEntries(depthCounts.map((count, index) => [index + 1, count])),
          depthCompletionRates: Object.fromEntries(
            depthCounts.map((_, index) => [
              index + 1,
              searched === 0
                ? null
                : depthCounts.slice(index).reduce((sum, count) => sum + count, 0) / searched,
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
      const { view, seat } = JSON.parse(entry.toString()) as Turn;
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
