import { appendFileSync, readFileSync, renameSync, truncateSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { parseArgs } from "node:util";
import { seededRandom } from "@tetraboard/game-core";
import type { DeepWeights } from "../src/cpu/fast/evaluate.ts";
import { benchCandidates, isBenchCandidate } from "./candidates.ts";
import { runGame } from "./tune-game.ts";

type Weight = keyof DeepWeights;
type Settings = {
  type: "spsa";
  candidate: string;
  selected: Weight[];
  iterations: number;
  seed: number;
  parallel: number;
  pairs: number;
  work: number;
  a: number;
  c: number;
};
type Round = { type: "round"; iteration: number; weights: DeepWeights; g: number; games: number };

function deepConfig(name: string) {
  const config = isBenchCandidate(name) ? benchCandidates[name] : undefined;
  if (config?.shape !== "deep") throw new Error("深い読みの候補を指定してください");
  return config;
}

function positiveInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value > 0;
}

async function playGames(
  games: number,
  parallel: number,
  jobFor: (index: number) => Parameters<typeof runGame>[0],
) {
  const results: Awaited<ReturnType<typeof runGame>>[] = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(games, parallel) }, async () => {
      while (next < games) {
        const index = next++;
        results[index] = await runGame(jobFor(index));
      }
    }),
  );
  return results;
}

function readWeights(input: unknown, base: DeepWeights): DeepWeights {
  if (!input || typeof input !== "object") throw new Error("重みの JSON が正しくありません");
  const weights = input as Record<string, unknown>;
  if (
    Object.keys(weights).length !== Object.keys(base).length ||
    Object.keys(base).some((key) => {
      const value = weights[key];
      return (
        !Object.hasOwn(weights, key) ||
        typeof value !== "number" ||
        !Number.isFinite(value) ||
        value < 0
      );
    })
  )
    throw new Error("重みの項目か値が正しくありません");
  return weights as DeepWeights;
}

export async function spsa(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      pairs: { type: "string" },
      work: { type: "string" },
      c: { type: "string" },
      a: { type: "string" },
      out: { type: "string" },
      resume: { type: "string" },
      iterations: { type: "string" },
    },
  });
  const prefix = values.resume ?? values.out ?? "spsa";
  const journal = `${prefix}.jsonl`;
  const output = `${prefix}.json`;
  let settings: Settings;
  const rounds: Round[] = [];
  let savedTarget: number | undefined;
  let journalBytes: number | undefined;
  if (values.resume !== undefined) {
    if (
      !prefix ||
      positionals.length ||
      Object.keys(values).some((key) => key !== "resume" && key !== "iterations")
    )
      throw new Error("--resume には接頭辞と任意の --iterations だけを指定してください");
    const journalData = readFileSync(journal);
    journalBytes = journalData.lastIndexOf(10) + 1;
    const [header, ...entries] = journalData
      .subarray(0, journalBytes)
      .toString()
      .trimEnd()
      .split("\n");
    settings = JSON.parse(header!);
    if (settings.type !== "spsa") throw new Error("SPSA の記録を指定してください");
    for (const line of entries) {
      const entry = JSON.parse(line) as Round | { type: "target"; iterations: number };
      if (entry.type === "target") {
        savedTarget = entry.iterations;
      } else if (entry.type === "round" && entry.iteration === rounds.length + 1) {
        rounds.push(entry);
      } else {
        throw new Error("SPSA の反復の記録が正しくありません");
      }
    }
  } else {
    const [candidate = "", selection, iterations, seed, parallel] = positionals;
    const config = deepConfig(candidate);
    const selected =
      selection === "all" ? Object.keys(config.weights) : (selection?.split(",") ?? []);
    if (
      !prefix ||
      values.iterations !== undefined ||
      positionals.length > 5 ||
      !selected.length ||
      new Set(selected).size !== selected.length ||
      selected.some((name) => !Object.hasOwn(config.weights, name))
    )
      throw new Error("SPSA の引数が正しくありません。tune --help");
    settings = {
      type: "spsa",
      candidate,
      selected: selected as Weight[],
      iterations: Number(iterations),
      seed: Number(seed),
      parallel: Number(parallel ?? availableParallelism()),
      pairs: Number(values.pairs ?? 8),
      work: Number(values.work ?? config.work),
      a: Number(values.a ?? 0.05),
      c: Number(values.c ?? 0.1),
    };
  }
  const { candidate, selected, seed, parallel, pairs, work, a, c } = settings;
  const target = Number(values.iterations ?? savedTarget ?? settings.iterations);
  if (
    ![settings.iterations, target, parallel, pairs, work, 2 * pairs].every(positiveInteger) ||
    target < rounds.length ||
    ![seed, seed + target * pairs - 1].every(Number.isSafeInteger) ||
    !Number.isFinite(a) ||
    a <= 0 ||
    !Number.isFinite(c) ||
    c <= 0 ||
    c > 1
  )
    throw new Error("SPSA の数値が正しくありません。tune --help");
  const config = { ...deepConfig(candidate), work };
  let weights = rounds.length
    ? readWeights(rounds.at(-1)!.weights, config.weights)
    : config.weights;
  if (journalBytes === undefined)
    writeFileSync(journal, JSON.stringify(settings) + "\n", { flag: "wx" });
  else
    // 改行まで書けた反復から再開する。
    truncateSync(journal, journalBytes);
  if (target !== (savedTarget ?? settings.iterations))
    appendFileSync(journal, JSON.stringify({ type: "target", iterations: target }) + "\n");
  const checkpoint = () => {
    const result = { settings, target, completedIterations: rounds.length, weights };
    writeFileSync(`${output}.tmp`, JSON.stringify(result, null, 2) + "\n");
    renameSync(`${output}.tmp`, output);
    return result;
  };
  checkpoint();

  for (let k = rounds.length; k < target; k++) {
    const start = seed + k * pairs;
    const random = seededRandom(start);
    const ak = a / (k + 1 + settings.iterations * 0.1) ** 0.602;
    const ck = c / (k + 1) ** 0.101;
    const signs = selected.map(() => (random() < 0.5 ? -1 : 1));
    const plus = { ...weights };
    const minus = { ...weights };
    for (const [index, key] of selected.entries()) {
      const delta = (weights[key] || 0.01) * ck * signs[index]!;
      plus[key] = Math.max(0, weights[key] + delta);
      minus[key] = Math.max(0, weights[key] - delta);
    }
    const games = pairs * 2;
    const results = await playGames(games, parallel, (index) => {
      const pair = Math.floor(index / 2);
      const positive = index % 2 === 0;
      return {
        name: candidate,
        config,
        limit: 400,
        record: false,
        seed: start + pair,
        seat: (k * pairs + pair) % 4,
        weights: positive ? plus : minus,
        opponentWeights: positive ? minus : plus,
      };
    });
    let total = 0;
    for (let i = 0; i < games; i += 2) total += results[i]!.score - results[i + 1]!.score;
    const g = total / pairs;
    const updated = { ...weights };
    for (const [index, key] of selected.entries()) {
      const change = Math.max(-0.2, Math.min(0.2, ak * g * signs[index]!));
      updated[key] *= 1 + change;
    }
    weights = updated;
    const round: Round = { type: "round", iteration: k + 1, weights, g, games };
    appendFileSync(journal, JSON.stringify(round) + "\n");
    rounds.push(round);
    checkpoint();
  }
  console.log(JSON.stringify(checkpoint(), null, 2));
}

export async function validate(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: { work: { type: "string" } },
  });
  const [candidate = "", path, count, start, concurrent] = positionals;
  const base = deepConfig(candidate);
  const config = { ...base, work: Number(values.work ?? base.work) };
  const games = Number(count);
  const seed = Number(start);
  const parallel = Number(concurrent ?? availableParallelism());
  if (
    !path ||
    positionals.length > 5 ||
    games < 2 ||
    ![games, parallel, config.work].every(positiveInteger) ||
    ![seed, seed + games - 1].every(Number.isSafeInteger)
  )
    throw new Error("検証の引数が正しくありません。tune --help");
  const input: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (input && typeof input === "object" && "settings" in input) {
    const { settings, target } = input as { settings: Settings; target?: number };
    if (settings.type === "spsa") {
      const last = settings.seed + (target ?? settings.iterations) * settings.pairs - 1;
      if (seed <= last && seed + games - 1 >= settings.seed)
        throw new Error("合わせ込みと異なる種を指定してください");
    }
  }
  const weights = readWeights(
    input && typeof input === "object" && "weights" in input ? input.weights : input,
    config.weights,
  );
  const results = await playGames(games, parallel, (index) => ({
    name: candidate,
    seed: seed + index,
    seat: index % 4,
    limit: 400,
    config,
    weights,
    record: false,
  }));
  const unfinished = results.filter((game) => game.unfinished).length;
  const meanScore = results.reduce((sum, { score }) => sum + score, 0) / games;
  const variance =
    results.reduce((sum, { score }) => sum + (score - meanScore) ** 2, 0) / (games - 1);
  const halfWidth = 1.96 * Math.sqrt(variance / games);
  console.log(
    JSON.stringify(
      {
        mode: "validate",
        games,
        startSeed: seed,
        unfinished,
        unfinishedRate: unfinished / games,
        upper: `${candidate} (調整後)`,
        lower: candidate,
        meanScore,
        confidence95: [Math.max(0, meanScore - halfWidth), Math.min(1, meanScore + halfWidth)],
      },
      null,
      2,
    ),
  );
}
