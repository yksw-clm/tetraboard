import { writeFileSync } from "node:fs";
import { createInitialState } from "../src/engine/game.ts";
import { SearchPosition } from "../src/cpu/position.ts";
import { stopCountingWork } from "../src/work.ts";
import { numberArg, readJsonLines, usiToMove, type BookSample } from "./usi.ts";

const [
  input,
  out = new URL("../src/rated-cpu/book-data.ts", import.meta.url),
  marginS = "60",
  temperatureS = "25",
] = process.argv.slice(2);
const margin = numberArg(marginS, "margin", 0, false);
const temperature = numberArg(temperatureS, "temperature", Number.MIN_VALUE, false);
stopCountingWork();
const initialPosition = { ...createInitialState(), turn: "south" as const };
const entries = new Map<string, { hash: number; check: number; moves: [number, number][] }>();
if (!input) throw new Error("読みの JSONL を指定してください");
for (const { moves, candidates } of readJsonLines<BookSample>(input)) {
  if (!candidates.length) continue;
  const position = new SearchPosition(initialPosition);
  for (const move of moves) position.play(usiToMove(move));
  const key = `${position.hash}:${position.checkHash}`;
  if (entries.has(key)) continue;
  const best = candidates[0]!.score;
  if (Math.abs(best) >= 3000) continue;
  const kept = candidates
    .filter((c) => c.score >= best - margin)
    .map(
      (c) =>
        [
          usiToMove(c.move),
          Math.max(1, Math.round(255 * Math.exp((c.score - best) / temperature))),
        ] as [number, number],
    );
  entries.set(key, { hash: position.hash, check: position.checkHash, moves: kept });
}
const sorted = [...entries.values()].toSorted((a, b) => (a.hash >>> 0) - (b.hash >>> 0));
const bytes: number[] = [];
const u32 = (x: number) => bytes.push(x & 255, (x >>> 8) & 255, (x >>> 16) & 255, (x >>> 24) & 255);
for (const e of sorted) {
  u32(e.hash);
  u32(e.check);
  bytes.push(e.moves.length);
  for (const [move, weight] of e.moves) bytes.push(move & 255, move >>> 8, weight);
}
const base64 = Buffer.from(bytes).toString("base64");
writeFileSync(
  out,
  `// 生成したファイル。手で直さない（packages/shogi/bench/build-book.ts）。\n` +
    `// 局面 ${sorted.length}、${bytes.length} バイト。\n` +
    `export const bookData =\n  "${base64}";\n`,
);
console.log("positions", sorted.length, "bytes", bytes.length);
