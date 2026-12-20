import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readSearchProgress, settings } from "../src/cpu/choose.ts";
import { readWork } from "../src/work.ts";
import { Position } from "../src/cpu/position.ts";
import { play } from "./game.ts";
import { measureCpu, type Measure } from "./measure.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("timing [--quick] [--chromium]");
  process.exit(0);
}
if (args.some((arg) => arg !== "--quick" && arg !== "--chromium"))
  throw new Error("Unknown timing option");
const quick = args.includes("--quick");
const corpus: Array<{ view: Parameters<Measure>[0]; seat: number }> = [];

const games = quick ? 6 : 200;
const startSeed = 99;
const targetPlies = [0, 7, 18, 27, 36, 53, 80, 150, 210];

for (let index = 0; index < games; index++) {
  const mode = index % 2 === 0 ? "singles" : "doubles";
  const drop = mode === "singles" && index % 4 === 2 ? 12 : undefined;
  const targetPly = targetPlies[Math.floor(index / 3) % targetPlies.length]!;
  let widestCount = 0;
  let last: (typeof corpus)[number] | undefined;
  let widest: (typeof corpus)[number] | undefined;
  let sampled: (typeof corpus)[number] | undefined;
  for (const turn of play(mode, startSeed + index, () => (index % 5 === 4 ? 0 : 1), drop)) {
    if (turn.view.moveCount === targetPly) sampled = turn;
    const count = new Position({ ...turn.view, colors: turn.view.colors!, turn: turn.seat }).moves()
      .length;
    if (count > widestCount) {
      widestCount = count;
      widest = turn;
    }
    last = turn;
  }
  const selected = index % 3 === 0 ? widest : index % 3 === 1 ? last : (sampled ?? last);
  if (selected) corpus.push(selected);
}

const strongGames = quick ? 4 : 32;
const strongStartSeed = 300;
for (let index = 0; index < strongGames; index++) {
  const mode = index % 2 === 0 ? "singles" : "doubles";
  const selfPlay = index % 4 < 2;
  const drop = mode === "singles" && index % 8 >= 4 ? 12 : undefined;
  const levelFor = (seat: number) => (selfPlay || seat % 2 === 0 ? 3 : 2);
  const game = play(mode, strongStartSeed + index, levelFor, drop);
  const searched: Array<{ turn: (typeof corpus)[number]; work: number }> = [];
  let next = game.next();
  while (!next.done) {
    const turn = next.value;
    // 次の局面まで進めると、この局面の着手を選んだ仕事が残る。
    next = game.next();
    if (levelFor(turn.seat) === 3 && readSearchProgress().shortcut === null) {
      searched.push({ turn, work: readWork() });
    }
  }

  const lastThird = Math.floor((2 * next.value.moveCount) / 3);
  const middle = searched.filter(
    ({ turn }) => turn.view.moveCount >= 8 && turn.view.moveCount < lastThird,
  );
  const late = searched.filter(({ turn }) => turn.view.moveCount >= Math.max(8, lastThird));
  for (const phase of [middle, late]) {
    corpus.push(
      ...phase
        .toSorted((a, b) => b.work - a.work)
        .slice(0, 3)
        .map(({ turn }) => turn),
    );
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
    if (level === 3 && !quick && searched.length < 150)
      throw new Error(`Expected at least 150 Lv3 searches, got ${searched.length}`);
    const depthCounts = [1, 2, 3, 4].map(
      (depth) => searched.filter(({ search }) => search.depth === depth).length,
    );
    const targetBySeats = [4, 3, 2].map((seats) => {
      const group = searched.filter((position) => position.seats === seats);
      const target = level === 3 ? seats : level;
      return [
        seats,
        {
          searched: group.length,
          completed: group.filter(({ search }) => search.depth === target).length,
        },
      ] as const;
    });
    const times = measurements.map(({ ms }) => ms).toSorted((a, b) => a - b);
    const workSamples = measurements.map((sample) => sample.work);
    console.log(
      JSON.stringify({
        level,
        games,
        startSeed,
        strongGames,
        strongStartSeed,
        positions: corpus.length,
        samples: times.length,
        meanMs: times.reduce((sum, value) => sum + value, 0) / times.length,
        p95Ms: times[Math.ceil(times.length * 0.95) - 1],
        maxMs: times.at(-1),
        meanWork: workSamples.reduce((sum, value) => sum + value, 0) / workSamples.length,
        maxWork: workSamples.reduce((max, value) => Math.max(max, value), 0),
        search: {
          positions: searched.length,
          // 次の仕事を足す前に打ち切るため、上限の直前でも予算を使い切る。
          budgetReached: searched.filter(
            ({ search, seats, work }) =>
              work === settings[level].work || search.depth < (level === 3 ? seats : level),
          ).length,
          forced: positions.filter(({ search }) => search.shortcut === "forced").length,
          immediateWins: positions.filter(({ search }) => search.shortcut === "immediate_win")
            .length,
          targetBySeats: Object.fromEntries(targetBySeats),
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

if (args.includes("--chromium")) {
  // Playwright は apps/web が使っている版を使う。
  const requireWeb = createRequire(new URL("../../../apps/web/package.json", import.meta.url));
  const { chromium } = requireWeb(
    "playwright",
  ) as typeof import("../../../apps/web/node_modules/playwright/index.js");
  const directory = mkdtempSync(join(tmpdir(), "four-gomoku-timing-"));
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
