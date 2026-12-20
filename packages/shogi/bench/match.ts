import { matchScore, play, type BenchLevel } from "./game.ts";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log(
    "match <level> <opponent-level> <games> [seed]  (opponent 0: uniform random, -1: simple reader)",
  );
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
  level <= 0 ||
  !isLevel(opponent) ||
  ![games, startSeed, startSeed + games - 1].every(Number.isSafeInteger) ||
  games < 2 ||
  games % 2 !== 0
)
  throw new Error("Invalid match arguments. Use --help. Games must be a multiple of 2.");

const scores: number[] = [];
let moves = 0;
// 終わり方を、調べるレベルの勝ち・引分・負けに分けて数える（500 手は move_limit）。
const endings: Record<string, number> = {};
for (let index = 0; index < games; index++) {
  const seat = index % 2;
  const game = play(startSeed + index, (turn) => (turn === seat ? level : opponent));
  let next = game.next();
  while (!next.done) next = game.next();
  scores.push(matchScore(next.value, seat));
  moves += next.value.moveNumber;
  const score = scores.at(-1)!;
  const outcome = score === 1 ? "win" : score === 0 ? "loss" : "draw";
  const reason = next.value.result?.reason ?? "move_limit";
  endings[`${outcome}:${reason}`] = (endings[`${outcome}:${reason}`] ?? 0) + 1;
}
const meanScore = scores.reduce((sum, score) => sum + score, 0) / games;
const variance = scores.reduce((sum, score) => sum + (score - meanScore) ** 2, 0) / (games - 1);
const halfWidth = 1.96 * Math.sqrt(variance / games);
// 全勝などで分散が 0 なら、同じ結果の出る確率の二項区間からスコアを囲う。
const sameResultLower = 0.025 ** (1 / games);
const confidence95 =
  variance === 0
    ? [meanScore * sameResultLower, 1 - (1 - meanScore) * sameResultLower]
    : [Math.max(0, meanScore - halfWidth), Math.min(1, meanScore + halfWidth)];
console.log(
  JSON.stringify(
    {
      level,
      opponent,
      games,
      startSeed,
      meanScore,
      confidence95,
      wins: scores.filter((score) => score === 1).length,
      draws: scores.filter((score) => score === 0.5).length,
      losses: scores.filter((score) => score === 0).length,
      meanMoves: moves / games,
      endings,
    },
    null,
    2,
  ),
);
