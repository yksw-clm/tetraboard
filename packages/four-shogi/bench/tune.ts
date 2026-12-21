import { appendFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { chooseDeepWithWork, type DeepSearchConfig } from "../src/cpu/deep.ts";
import type { DeepWeights } from "../src/cpu/fast/evaluate.ts";
import type { FourShogiState, FourShogiView } from "../src/index.ts";
import { ratedCandidates, type RatedCandidate } from "../src/rated-cpu/index.ts";
import { matchScore, playWithCpu } from "./game.ts";

type Weight = keyof DeepWeights;
type Job = {
  seed: number;
  seat: number;
  limit: number;
  config: DeepSearchConfig;
  weights: DeepWeights;
  record: boolean;
};
type Result = {
  score: number;
  unfinished: boolean;
  turns: FourShogiView[];
  result: FourShogiState["result"];
  eliminations: FourShogiState["eliminations"];
};

function play({ seed, seat, limit, config, weights, record }: Job): Result {
  const trial = { ...config, weights };
  const turns = playWithCpu(
    "singles",
    true,
    seed,
    limit,
    (view, player, random) =>
      chooseDeepWithWork(view, player, player === seat ? trial : config, random).action,
  );
  const views: FourShogiView[] = [];
  let next = turns.next();
  while (!next.done) {
    if (record) views.push(next.value.view);
    next = turns.next();
  }
  return {
    score: matchScore(next.value, seat),
    unfinished: next.value.status !== "finished",
    turns: views,
    result: next.value.result,
    eliminations: next.value.eliminations,
  };
}

function runGame(job: Job): Promise<Result> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./tune.ts", import.meta.url), { workerData: job });
    let result: Result | undefined;
    worker.on("message", (value: Result) => {
      result = value;
    });
    worker.on("error", reject);
    worker.on("exit", (code) => {
      if (code === 0 && result) resolve(result);
      else reject(new Error(`調整の対局に失敗しました (${job.seed}): ${code}`));
    });
  });
}

if (!isMainThread) {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- Node の MessagePort は送信先が固定。
  parentPort!.postMessage(play(workerData as Job));
} else if (process.argv.includes("--help")) {
  console.log(
    "tune <tier> <weight[,weight...]> <games-per-trial> <seed> [parallel] [--out prefix] [--positions] [--limit 400] [--step 0.25]",
  );
} else {
  const args = process.argv.slice(2);
  const positional: string[] = [];
  let prefix = "tune";
  let record = false;
  let limit = 400;
  let step = 0.25;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--positions") record = true;
    else if (arg === "--limit") limit = Number(args[++i]);
    else if (arg === "--step") step = Number(args[++i]);
    else if (arg === "--out") {
      const path = args[++i];
      if (!path || path.startsWith("--")) throw new Error("--out に出力先の接頭辞が必要です");
      prefix = path;
    } else positional.push(arg);
  }
  const [name, requested, count, startSeed, concurrency] = positional;
  const games = Number(count);
  const seed = Number(startSeed);
  const parallel = Number(concurrency ?? availableParallelism());
  const config = Object.hasOwn(ratedCandidates, name ?? "")
    ? ratedCandidates[name as RatedCandidate]
    : undefined;
  if (config?.shape !== "deep") throw new Error("深い読みの段を指定してください。tune --help");
  const base = config;
  const names = requested?.split(",") ?? [];
  const weights = names.filter((key): key is Weight => Object.hasOwn(config.weights, key));
  if (
    positional.length > 5 ||
    !weights.length ||
    weights.length !== names.length ||
    new Set(weights).size !== weights.length ||
    ![games, seed, parallel, limit, seed + (1 + weights.length) * games - 1].every(
      Number.isSafeInteger,
    ) ||
    games < 1 ||
    parallel < 1 ||
    limit < 1 ||
    limit > 400 ||
    !(step > 0 && step <= 1)
  )
    throw new Error("調整の引数が正しくありません。tune --help");

  // 各重みの ± と現状に同じ種と席を割り当て、確認には別の種の範囲を残す。
  let chosen: DeepWeights = config.weights;
  const rounds: Record<string, unknown>[] = [];
  let validation: { seed: number; before: number; after: number } | undefined;
  const settings = { args, name, weights, games, seed, parallel, limit, step, record };
  const journal = `${prefix}.jsonl`;
  const output = `${prefix}.json`;
  const positions = `${prefix}.positions.jsonl`;
  writeFileSync(journal, JSON.stringify({ type: "settings", ...settings }) + "\n", { flag: "wx" });
  if (record) writeFileSync(positions, "", { flag: "wx" });
  function checkpoint() {
    const result = { settings, weights: chosen, rounds, validation };
    writeFileSync(`${output}.tmp`, JSON.stringify(result, null, 2) + "\n");
    renameSync(`${output}.tmp`, output);
    return result;
  }
  async function compare(phase: string, start: number, trials: readonly DeepWeights[]) {
    appendFileSync(journal, JSON.stringify({ type: "phase", phase, seed: start, trials }) + "\n");
    // 1 位の持分は 1、1/2、1/3、1/4。完了順で丸め誤差が変わらないよう整数で足す。
    const scoreUnits = 12;
    const totals = trials.map(() => 0);
    let nextGame = 0;
    await Promise.all(
      Array.from({ length: Math.min(parallel, games * trials.length) }, async () => {
        while (nextGame < games * trials.length) {
          const game = nextGame++;
          const trial = game % trials.length;
          const index = Math.floor(game / trials.length);
          const job = {
            seed: start + index,
            seat: index % 4,
            limit,
            config: base,
            weights: trials[trial]!,
            record,
          };
          const { score, unfinished, turns, result, eliminations } = await runGame(job);
          const entry = { phase, trial, seed: job.seed, seat: job.seat, score, unfinished };
          // 完了した局はラウンドの完了に関係なく残す。
          appendFileSync(journal, JSON.stringify({ type: "game", ...entry }) + "\n");
          if (record)
            appendFileSync(
              positions,
              JSON.stringify({ ...entry, result, eliminations, views: turns }) + "\n",
            );
          totals[trial]! += Math.round(score * scoreUnits);
        }
      }),
    );
    return totals.map((total) => total / scoreUnits / games);
  }

  checkpoint();
  for (const [index, weight] of weights.entries()) {
    const current = chosen[weight];
    const delta = (Math.abs(current) || 1) * step;
    const values = [current, Math.max(0, current - delta), current + delta];
    const start = seed + index * games;
    const scores = await compare(
      weight,
      start,
      values.map((value) => ({ ...chosen, [weight]: value })),
    );
    const best = scores.indexOf(Math.max(...scores));
    chosen = { ...chosen, [weight]: values[best]! };
    const round = { weight, seed: start, values, scores, selected: chosen[weight] };
    rounds.push(round);
    appendFileSync(journal, JSON.stringify({ type: "round", ...round }) + "\n");
    checkpoint();
  }
  const start = seed + weights.length * games;
  const [before, after] = await compare("validation", start, [config.weights, chosen]);
  validation = { seed: start, before: before!, after: after! };
  console.log(JSON.stringify(checkpoint(), null, 2));
}
