import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { isBenchCandidate } from "./candidates.ts";
import { summarizeMeasurements, type Measurement } from "./measure.ts";
import { ratedCorpus } from "./rated-corpus.ts";
import { choose, type TimingRequest } from "./workerd-entry.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("workerd-timing [--quick] [候補...]");
  process.exit(0);
}
const names = args.filter((arg) => arg !== "--quick");
if (!names.every(isBenchCandidate))
  throw new Error("候補が正しくありません。workerd-timing --help");
const candidates = names.length ? names : (["F"] as const);
const corpus = ratedCorpus(args.includes("--quick"));
const plugin = realpathSync(
  new URL("../../../apps/realtime/node_modules/@cloudflare/vite-plugin", import.meta.url),
);
const requirePlugin = createRequire(join(plugin, "package.json"));
const { Miniflare, convertV4MiniflareOptions } = requirePlugin("miniflare");
const directory = mkdtempSync(join(tmpdir(), "four-shogi-workerd-"));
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
      name: "four-shogi-bench",
      modules: true,
      modulesRoot: directory,
      scriptPath,
      compatibilityDate: "2026-12-01",
    }),
  );
  try {
    const base = await runtime.ready;
    const call = async (path: string, body: string) => {
      const start = performance.now();
      const response = await fetch(new URL(path, base), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      if (!response.ok)
        throw new Error(`計測用 Worker の応答に失敗しました: ${await response.text()}`);
      const result = (await response.json()) as TimingRequest["echo"];
      return { ms: performance.now() - start, result };
    };
    for (const candidate of candidates) {
      const nodeSamples: Measurement[] = [];
      const workerSamples: Measurement[] = [];
      let echoMs = 0;
      for (const { view, seat } of corpus) {
        for (let seed = 0; seed <= 5; seed++) {
          const start = performance.now();
          const echo = choose(view, seat, candidate, seed);
          const nodeMs = performance.now() - start;
          const payload: TimingRequest = { view, seat, candidate, seed, echo };
          const body = JSON.stringify(payload);
          const baseline = await call("/echo", body);
          const { ms, result } = await call("/choose", body);
          if (!isDeepStrictEqual(result, echo))
            throw new Error(`Node と workerd の探索結果が異なります: ${candidate}`);
          if (seed === 0) continue;
          echoMs += baseline.ms;
          nodeSamples.push({
            ms: nodeMs,
            work: echo.work,
            depth: echo.completedDepth ?? undefined,
          });
          workerSamples.push({
            ms: Math.max(0, ms - baseline.ms),
            work: result.work,
            depth: result.completedDepth ?? undefined,
          });
        }
      }
      const node = summarizeMeasurements(nodeSamples);
      const workerd = summarizeMeasurements(workerSamples);
      console.log(
        JSON.stringify({
          candidate,
          positions: corpus.length,
          samples: nodeSamples.length,
          node,
          workerd,
          meanEchoMs: echoMs / nodeSamples.length,
          ratio: {
            mean: workerd.meanMs / node.meanMs,
            p95: workerd.p95Ms / node.p95Ms,
            max: workerd.maxMs / node.maxMs,
          },
        }),
      );
    }
  } finally {
    await runtime.dispose();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
