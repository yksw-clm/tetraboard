// 計測用の「簡単な読みの相手」。五を作る、四を止める、窓の点を比べる、という人の指し方をまねる（CI の外だけで使う）。
import { DIRECTIONS, SIZE } from "@tetraboard/gomoku/board";
import { CELL_COUNT, CENTER, Position, square } from "../src/cpu/position.ts";
import type { FourGomokuAction, FourGomokuView } from "../src/game.ts";

const points = [0, 2, 18, 130, 900];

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

const action = (index: number): FourGomokuAction => ({ type: "place", ...square(index) });

export function chooseSimple(view: FourGomokuView, random: () => number): FourGomokuAction | null {
  const seat = view.turn;
  if (seat === null || view.end !== null || view.colors === null) return null;
  const position = new Position({ ...view, colors: view.colors, turn: seat });
  const enemies = position.state.order.filter(
    (other) => position.sides[other] !== position.sides[seat],
  );
  const active = new Set([seat, ...enemies].map((other) => position.sides[other]));
  const moves = view.board.flatMap((cell, index) => (cell === null ? [index] : []));
  const pick = (choices: number[]) => action(choices[Math.floor(random() * choices.length)]!);
  if (moves.length === 0) return null;
  if (position.empty === CELL_COUNT) return action(CENTER);
  const wins = moves.filter((index) => position.wins(index, seat));
  if (wins.length) return pick(wins);
  for (const enemy of enemies) {
    const threats = moves.filter((index) => position.wins(index, enemy));
    if (threats.length) return pick(threats);
  }

  function score(index: number): number {
    let total = 0;
    for (const window of windows[index]!) {
      let side = -1;
      let count = 0;
      for (const cell of window) {
        const occupant = view.board[cell];
        if (occupant == null) continue;
        const owner = position.sides[occupant]!;
        if (count > 0 && side !== owner) {
          count = 0;
          break;
        }
        side = owner;
        count++;
      }
      if (active.has(side)) total += points[count]!;
    }
    return total;
  }

  const scored = moves.map((index) => ({ index, score: score(index) }));
  const best = Math.max(...scored.map((move) => move.score));
  return pick(scored.filter((move) => move.score === best).map((move) => move.index));
}
