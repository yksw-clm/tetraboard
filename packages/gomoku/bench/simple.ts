// 計測用の「簡単な読みの相手」。五を作る、四を止める、窓の点を比べる、という人の指し方をまねる（CI の外だけで使う）。
import { DIRECTIONS, SIZE } from "../src/board.ts";
import { CELL_COUNT, Position, squares } from "../src/cpu/position.ts";
import type { GomokuAction, GomokuView } from "../src/game.ts";

const points = [0, 2, 18, 130, 900];
const CENTER = Math.floor(CELL_COUNT / 2);

const windows = Array.from({ length: CELL_COUNT }, () => [] as number[][]);
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    for (const { x: dx, y: dy } of DIRECTIONS) {
      const endX = x + 4 * dx;
      const endY = y + 4 * dy;
      if (endX < 0 || endX >= SIZE || endY < 0 || endY >= SIZE) continue;
      const cells = Array.from({ length: 5 }, (_, step) => (y + step * dy) * SIZE + x + step * dx);
      for (const cell of cells) windows[cell]!.push(cells);
    }
  }
}

const action = (index: number): GomokuAction => ({ type: "place", ...squares[index]! });

export function chooseSimple(view: GomokuView, random: () => number): GomokuAction | null {
  const seat = view.turn;
  if (seat === null || view.end !== null || view.black === null) return null;
  const position = new Position(view);
  const moves = squares.flatMap((_, index) => (position.legal(index, seat) ? [index] : []));
  const pick = (choices: number[]) => action(choices[Math.floor(random() * choices.length)]!);
  if (moves.length === 0) return null;
  if (position.empty === CELL_COUNT) return action(CENTER);
  const wins = moves.filter((index) => position.wins(index, seat));
  if (wins.length) return pick(wins);
  const threats = moves.filter((index) => position.wins(index, 1 - seat));
  if (threats.length) return pick(threats);

  function score(index: number): number {
    let total = 0;
    for (const window of windows[index]!) {
      let side = -1;
      let count = 0;
      for (const cell of window) {
        const occupant = view.board[cell];
        if (occupant == null) continue;
        if (count > 0 && side !== occupant) {
          count = 0;
          break;
        }
        side = occupant;
        count++;
      }
      total += points[count]!;
    }
    return total;
  }

  const scored = moves.map((index) => ({ index, score: score(index) }));
  const best = Math.max(...scored.map((move) => move.score));
  return pick(scored.filter((move) => move.score === best).map((move) => move.index));
}
