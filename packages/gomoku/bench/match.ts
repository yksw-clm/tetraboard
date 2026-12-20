import { matchScore, play, type BenchLevel } from "./game.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("match <level> <opponent-level> <games> [seed]");
  console.log("Opponent levels: -1 simple, 0 random, 1–3 CPU.");
  process.exit(0);
}
const [levelArg = "3", opponentArg = "2", countArg = "200", seedArg = "1"] = args;
const level = Number(levelArg);
const opponent = Number(opponentArg);
const games = Number(countArg);
const startSeed = Number(seedArg);
function isLevel(value: number): value is BenchLevel {
  return value === -1 || value === 0 || value === 1 || value === 2 || value === 3;
}
if (
  args.length > 4 ||
  !isLevel(level) ||
  level === -1 ||
  level === 0 ||
  !isLevel(opponent) ||
  ![games, startSeed, startSeed + games - 1].every(Number.isSafeInteger) ||
  games < 2 ||
  games % 2 !== 0
)
  throw new Error("Invalid match arguments. Use --help. Games must be a multiple of 2.");

const scores: number[] = [];
let moves = 0;
const lossLengths: number[] = [];
for (let index = 0; index < games; index++) {
  const seat = index % 2;
  const game = play(startSeed + index, (turn) => (turn === seat ? level : opponent));
  let next = game.next();
  while (!next.done) next = game.next();
  const score = matchScore(next.value, seat);
  scores.push(score);
  if (score === 0) lossLengths.push(next.value.moveCount);
  moves += next.value.moveCount;
}
const meanScore = scores.reduce((sum, score) => sum + score, 0) / games;
const variance = scores.reduce((sum, score) => sum + (score - meanScore) ** 2, 0) / (games - 1);
const halfWidth = 1.96 * Math.sqrt(variance / games);
const losses = lossLengths.toSorted((a, b) => a - b);
const wins = scores.filter((score) => score === 1).length;
const middle = Math.floor(losses.length / 2);
const medianLossMoves = losses.length
  ? (losses[middle]! + losses[Math.floor((losses.length - 1) / 2)]!) / 2
  : null;
console.log(
  JSON.stringify(
    {
      level,
      opponent,
      games,
      startSeed,
      wins,
      draws: games - wins - losses.length,
      losses: losses.length,
      meanScore,
      confidence95: [Math.max(0, meanScore - halfWidth), Math.min(1, meanScore + halfWidth)],
      meanMoves: moves / games,
      minLossMoves: losses[0] ?? null,
      medianLossMoves,
    },
    null,
    2,
  ),
);
