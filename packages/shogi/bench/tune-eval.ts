import { writeFileSync, readFileSync } from "node:fs";
import { createInitialState } from "../src/engine/game.ts";
import { SearchPosition } from "../src/cpu/position.ts";
import { features, initialWeights, WEIGHT_COUNT } from "../src/rated-cpu/evaluate.ts";
import { stopCountingWork } from "../src/work.ts";
import { numberArg, readJsonLines, usiToMove, type GameSample } from "./usi.ts";

const [
  inputs,
  out = new URL("../src/rated-cpu/weight-data.ts", import.meta.url),
  lambdaS = "0.5",
  epochsS = "8",
  maxS = "1500000",
  initS,
] = process.argv.slice(2);
const lambda = numberArg(lambdaS, "lambda", 0, false);
const epochs = numberArg(epochsS, "epochs", 1);
const maxPositions = numberArg(maxS, "maxPositions", 1);
if (!inputs || lambda > 1) throw new Error("自己対局の JSONL と 0〜1 の lambda を指定してください");
const SCALE = 600;
const FEATURES = 160;
stopCountingWork();

const initialPosition = { ...createInitialState(), turn: "south" as const };

const feats = new Int16Array(maxPositions * FEATURES);
const counts = new Uint8Array(maxPositions);
const targets = new Float32Array(maxPositions);
let n = 0;
const index = new Int32Array(256);
const sign = new Int8Array(256);
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
outer: for (const file of inputs.split(",")) {
  for (const game of readJsonLines<GameSample>(file)) {
    const position = new SearchPosition(initialPosition);
    for (let ply = 0; ply < game.moves.length; ply++) {
      const move = usiToMove(game.moves[ply]!);
      const score = game.scores[ply];
      if (
        score != null &&
        Math.abs(score) < 2500 &&
        !position.inCheck() &&
        !position.capture(move)
      ) {
        const count = features(position, index, sign);
        for (let i = 0; i < count; i++) feats[n * FEATURES + i] = sign[i]! * (index[i]! + 1);
        counts[n] = count;
        const south = position.turn === 0 ? score : -score;
        targets[n] = lambda * sigmoid(south / SCALE) + (1 - lambda) * game.result;
        n++;
        if (n >= maxPositions) break outer;
      }
      position.play(move);
    }
  }
}
if (n === 0) throw new Error("学習に使える局面がありません");
console.log("positions", n);

const weights = initS
  ? Float64Array.from(JSON.parse(readFileSync(initS, "utf8")) as number[])
  : initialWeights();
if (weights.length !== WEIGHT_COUNT) throw new Error("初期重みの数が合いません");
const m = new Float64Array(WEIGHT_COUNT);
const v = new Float64Array(WEIGHT_COUNT);
const grad = new Float64Array(WEIGHT_COUNT);
const touched = new Uint8Array(WEIGHT_COUNT);
const validation = Math.floor(n * 0.05);
const order = Int32Array.from({ length: n - validation }, (_, i) => i + validation);
let seed = 12345;
const rand = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32;

function predict(p: number) {
  let s = 0;
  const base = p * FEATURES;
  for (let i = 0; i < counts[p]!; i++) {
    const f = feats[base + i]!;
    s += f > 0 ? weights[f - 1]! : -weights[-f - 1]!;
  }
  return sigmoid(s / SCALE);
}
function loss(from: number, to: number) {
  let total = 0;
  for (let p = from; p < to; p++) {
    const q = Math.min(Math.max(predict(p), 1e-7), 1 - 1e-7);
    const t = targets[p]!;
    total -= t * Math.log(q) + (1 - t) * Math.log(1 - q);
  }
  return total / Math.max(1, to - from);
}
let bestLoss = loss(0, validation);
let best = Float64Array.from(weights);
console.log("start validation", bestLoss.toFixed(5));
const lr = Number(process.env.LR ?? 1);
const batch = 2048;
let step = 0;
for (let epoch = 0; epoch < epochs; epoch++) {
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const t = order[i]!;
    order[i] = order[j]!;
    order[j] = t;
  }
  for (let start = 0; start < order.length; start += batch) {
    const end = Math.min(order.length, start + batch);
    for (let k = start; k < end; k++) {
      const p = order[k]!;
      const error = (predict(p) - targets[p]!) / SCALE;
      const base = p * FEATURES;
      for (let i = 0; i < counts[p]!; i++) {
        const f = feats[base + i]!;
        const w = f > 0 ? f - 1 : -f - 1;
        grad[w]! += f > 0 ? error : -error;
        touched[w] = 1;
      }
    }
    step++;
    const b1 = 0.9,
      b2 = 0.999;
    for (let w = 0; w < WEIGHT_COUNT; w++) {
      if (!touched[w]) continue;
      const g = (grad[w]! / (end - start)) * 1000;
      m[w] = b1 * m[w]! + (1 - b1) * g;
      v[w] = b2 * v[w]! + (1 - b2) * g * g;
      const mh = m[w]! / (1 - b1 ** step);
      const vh = v[w]! / (1 - b2 ** step);
      weights[w]! -= (lr * mh) / (Math.sqrt(vh) + 1e-8);
      grad[w] = 0;
      touched[w] = 0;
    }
  }
  const current = loss(0, validation);
  console.log("epoch", epoch, "validation", current.toFixed(5));
  // 検証の損失がいちばん小さかった巡の重みを残す。
  if (current < bestLoss) {
    bestLoss = current;
    best = Float64Array.from(weights);
  }
}
const bytes = Buffer.alloc(best.length * 2);
best.forEach((weight, offset) => bytes.writeInt16LE(Math.round(weight), offset * 2));
writeFileSync(
  out,
  `// 生成したファイル。手で直さない（packages/shogi/bench/tune-eval.ts）。\n` +
    `// 重み ${best.length} 個（Int16、リトルエンディアン）。\n` +
    `export const weightData =\n  "${bytes.toString("base64")}";\n`,
);
