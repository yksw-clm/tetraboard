import {
  appendJsonLine,
  bookMargin,
  BOOK_TEMPERATURE,
  engineSpec,
  numberArg,
  openUsi,
  resumeJsonLines,
  type BookSample,
} from "./usi.ts";

const [engineArg, maxPlyArg, minReachArg, out] = process.argv.slice(2);
if (!engineArg || !out)
  throw new Error("USI の設定、最大手数、到達確率の下限、出力先を指定してください");
const maxPly = numberArg(maxPlyArg, "maxPly", 0);
const minReach = numberArg(minReachArg, "minReach", Number.MIN_VALUE, false);
if (minReach > 1) throw new Error("minReach は 1 以下で指定してください");
const spec = engineSpec(engineArg);
const known = new Map(
  resumeJsonLines<BookSample>(out).map(({ moves, candidates }) => [moves.join(" "), candidates]),
);
const queue: { moves: string[]; reach: number }[] = [{ moves: [], reach: 1 }];
const engine = await openUsi({ ...spec, options: { ...spec.options, MultiPV: 5 } });
try {
  // 到達の見込みが大きい局面から読む。
  while (queue.length) {
    queue.sort((a, b) => b.reach - a.reach);
    const { moves, reach } = queue.shift()!;
    let candidates = known.get(moves.join(" "));
    if (!candidates) {
      engine.newGame();
      const analysis = await engine.think(moves);
      candidates = analysis.candidates.toSorted((a, b) => b.score - a.score);
      appendJsonLine(out, { moves, reach, candidates } satisfies BookSample);
    }
    if (moves.length >= maxPly || !candidates.length) continue;
    const best = candidates[0]!.score;
    const margin = bookMargin(moves.length);
    const kept = candidates.filter(({ score }) => score >= best - margin && Math.abs(score) < 3000);
    const weights = kept.map(({ score }) => Math.exp((score - best) / BOOK_TEMPERATURE));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    kept.forEach(({ move }, index) => {
      const next = (reach * weights[index]!) / total;
      if (next >= minReach) queue.push({ moves: [...moves, move], reach: next });
    });
  }
} finally {
  engine.close();
}
