// 計測用の「簡単な読みの相手」。初めて将棋を指す人に近い読みをまねる（CI の外だけで使う）。
// 1 手詰めは指す。指した後に、相手がすぐ取れる自分の駒の損（取り返せるなら差し引く）を引き、
// 駒の点が最もよい手から、点差 30 以内の手を一様に選ぶ。
import type { ShogiView } from "../src/index.ts";
import type { PlayAction } from "../src/action.ts";
import { values } from "../src/cpu/evaluate.ts";
import { SearchPosition, decode, encode } from "../src/cpu/position.ts";

const TIE = 30;

function threatenedLoss(position: SearchPosition): number {
  // 手番は相手。相手が取れる駒のうち、損の最も大きいものを返す。
  const mover = position.turn ^ 1;
  let worst = 0;
  for (const move of position.moves("captures")) {
    const victim = values[position.capture(move) & 31]!;
    const attacker = values[position.movingPiece(move) & 31]!;
    const captured = position.play(move);
    const to = move & 127;
    const recapture = position.attacked(to, mover);
    position.undo(move, captured);
    worst = Math.max(worst, recapture ? victim - attacker : victim);
  }
  return worst;
}

export function chooseSimple(view: ShogiView, random: () => number): PlayAction | null {
  if (view.status !== "playing" || view.legalActions.length === 0) return null;
  const position = new SearchPosition(view);
  const sign = position.turn === 0 ? 1 : -1;
  const scored: { move: number; score: number }[] = [];
  for (const move of view.legalActions.map(encode)) {
    const captured = position.play(move);
    if (position.inCheck() && !position.hasMove()) {
      position.undo(move, captured);
      return decode(move);
    }
    const score = sign * position.material - threatenedLoss(position);
    position.undo(move, captured);
    scored.push({ move, score });
  }
  const best = Math.max(...scored.map(({ score }) => score));
  const near = scored.filter(({ score }) => score >= best - TIE);
  return decode(near[Math.floor(random() * near.length)]!.move);
}
