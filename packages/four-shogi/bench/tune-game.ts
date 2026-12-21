import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import type { DeepSearchConfig } from "../src/cpu/deep.ts";
import type { DeepWeights } from "../src/cpu/fast/evaluate.ts";
import type { FourShogiState, FourShogiView } from "../src/index.ts";
import { chooseGuardedDeep } from "../src/rated-cpu/index.ts";
import { matchScore, playWithCpu } from "./game.ts";

type Job = {
  name: string;
  seed: number;
  seat: number;
  limit: number;
  config: DeepSearchConfig;
  weights: DeepWeights;
  record: boolean;
  opponentWeights?: DeepWeights;
};
type Result = {
  score: number;
  unfinished: boolean;
  turns: FourShogiView[];
  result: FourShogiState["result"];
  eliminations: FourShogiState["eliminations"];
};

function play({ name, seed, seat, limit, config, weights, record, opponentWeights }: Job): Result {
  const trial = { ...config, weights };
  const opponent = opponentWeights ? { ...config, weights: opponentWeights } : config;
  const turns = playWithCpu(
    "singles",
    true,
    seed,
    limit,
    (view, player, random) =>
      chooseGuardedDeep(view, player, player === seat ? trial : opponent, name, random).action,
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

export function runGame(job: Job): Promise<Result> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./tune-game.ts", import.meta.url), { workerData: job });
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
}
