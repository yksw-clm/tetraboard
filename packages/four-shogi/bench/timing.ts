import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { play } from "./game.ts";
import { measureCpu, type Measure } from "./measure.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("timing [--quick] [--chromium]\ntiming --rated [--quick] [--expansion] [A B C D E]");
  process.exit(0);
}
if (args.includes("--rated")) {
  await import("./rated-timing.ts");
  process.exit(0);
}
if (args.some((arg) => arg !== "--quick" && arg !== "--chromium"))
  throw new Error("Unknown timing option");
const quick = args.includes("--quick");
const corpus: Parameters<Measure>[0][] = [];
const seats: number[] = [];

function collect(turns: ReturnType<typeof play>, plies: readonly number[], handSample: boolean) {
  let mostDrops = 0;
  let late: { view: Parameters<Measure>[0]; seat: number } | undefined;
  for (const { view, seat } of turns) {
    if (plies.includes(view.moveNumber)) {
      corpus.push(view);
      seats.push(seat);
    }
    if (handSample && view.moveNumber >= 100) {
      const drops = view.legalActions.filter(({ type }) => type === "drop").length;
      if (drops > mostDrops) {
        mostDrops = drops;
        late = { view, seat };
      }
    }
  }
  if (late) {
    corpus.push(late.view);
    seats.push(late.seat);
  }
}

for (const [index, seed] of (quick
  ? [99, 101, 105, 107]
  : [99, 101, 105, 107, 109, 113, 115, 117]
).entries()) {
  const mode = index % 2 === 0 ? "singles" : "doubles";
  collect(
    play(mode, index % 4 < 2, seed, quick ? 36 : 230, () => 1),
    quick ? [5, 35] : [5, 35, 70, 100, 150, 200],
    !quick,
  );
}
for (const seed of quick ? [1038] : [1038, 1043, 1006, 1002]) {
  collect(
    play("singles", true, seed, quick ? 65 : 141, (seat) => (seat === seed % 4 ? 3 : 2)),
    quick ? [48, 64] : [48, 64, 80, 96, 112, 128, 140],
    !quick,
  );
}

async function benchmark(
  measure: (...args: Parameters<Measure>) => ReturnType<Measure> | Promise<ReturnType<Measure>>,
) {
  for (const level of [1, 2, 3] as const) {
    const measurements: ReturnType<Measure> = [];
    for (const [index, view] of corpus.entries())
      measurements.push(...(await measure(view, seats[index]!, level)));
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
      }),
    );
  }
}

if (args.includes("--chromium")) {
  // Playwright は apps/web が使っている版を使う。
  const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
  const { chromium } = requireWeb(
    "playwright",
  ) as typeof import("../../../apps/web/node_modules/playwright/index.js");
  const directory = mkdtempSync(join(tmpdir(), "four-shogi-timing-"));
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
