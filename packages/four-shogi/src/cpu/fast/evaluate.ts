import { handPieceKinds, sides, teamForSide } from "../../engine/types.ts";
import { destinations, neighbors, squares } from "./board.ts";
import type { FastPosition } from "./position.ts";

export const defaultDeepWeights = {
  handRook: 990,
  handGold: 572,
  handSilver: 495,
  handPawn: 110,
  pawnProgress: 6,
  mobility: 3,
  kingExchangeCost: 5000,
  guardedLoss: 0.45,
  unguardedLoss: 0.7,
  secondThreat: 0.65,
  thirdThreat: 0.45,
  fourthThreat: 0.35,
  ownTurnRisk: 0.18,
  totalRisk: 0.6,
  worstRisk: 0.4,
  check: 320,
  threatenedEscape: 32,
  defendedEscape: 8,
  trappedKing: 65,
  elimination: 4000,
  meanOpponent: 0.6,
  strongestOpponent: 0.4,
} as const;

export type DeepWeights = { readonly [Name in keyof typeof defaultDeepWeights]: number };
const rankValue = 1_000_000;

/**
 * 評価の作業領域。どれも型付き配列にする。数の配列を `fill(0)` で戻すと、整数だけの配列と小数を含む配列の
 * 形（V8 の map）が評価のたびに行き来し、workerd の V8 では最適化が外されて作り直しを繰り返した（ADR 0165）。
 */
export function createDeepScratch() {
  return {
    costs: new Uint16Array(4 * 81),
    assets: new Float64Array(4),
    order: new Uint8Array(4),
    worst: new Float64Array(4),
  };
}

// 評価の作業領域は探索ごとに一つ。返す評価ベクトルは各局面で独立させる。
export function createDeepEvaluator(weights: DeepWeights = defaultDeepWeights) {
  const handValues = [weights.handRook, weights.handGold, weights.handSilver, weights.handPawn];
  const urgency = [1, weights.secondThreat, weights.thirdThreat, weights.fourthThreat];
  const { costs, assets, order, worst } = createDeepScratch();
  return function evaluateDeep(position: FastPosition): readonly number[] {
    position.work.spend(4);
    const { state, board, active, enemies, kings, checks } = position;
    if (state.status === "finished") {
      const { result } = state;
      if (result.mode === "doubles")
        return sides.map((side) =>
          result.winner === null ? 0 : result.winner === teamForSide(side) ? rankValue : -rankValue,
        );
      const winners = result.standings.filter(({ rank }) => rank === 1).length;
      const scores = [0, 0, 0, 0];
      for (const { side, rank } of result.standings)
        scores[sides.indexOf(side)] = rank === 1 ? rankValue / winners : -(rank - 1) * rankValue;
      return scores;
    }
    const turn = sides.indexOf(state.turn);
    costs.fill(0);
    assets.fill(0);
    worst.fill(0);
    for (let from = 0; from < 81; from++) {
      const piece = board[from];
      if (!piece || !(active & (1 << piece.owner))) continue;
      const { owner, kind, value } = piece;
      assets[owner]! += value;
      if (kind === "pawn" && !piece.promoted) {
        const { x, y } = squares[from]!;
        const progress = owner === 0 ? 8 - y : owner === 1 ? x : owner === 2 ? y : 8 - x;
        assets[owner]! += weights.pawnProgress * progress;
      }
      for (const to of destinations(board, piece, from)) {
        const index = owner * 81 + to;
        const cost = kind === "king" ? weights.kingExchangeCost : value;
        if (!costs[index] || costs[index]! > cost) costs[index] = cost;
        if (kind !== "king" && board[to]?.owner !== owner) assets[owner]! += weights.mobility;
      }
    }

    let distance = 0;
    for (let offset = 0; offset < 4; offset++) {
      const side = (turn + offset) % 4;
      if (active & (1 << side)) order[side] = distance++;
    }
    for (let square = 0; square < 81; square++) {
      const piece = board[square];
      if (!piece || piece.kind === "king" || !(active & (1 << piece.owner))) continue;
      const { owner, value } = piece;
      const foes = enemies[owner]!;
      const guarded =
        costs[owner * 81 + square]! > 0 ||
        (state.mode === "doubles" && costs[((owner + 2) % 4) * 81 + square]! > 0);
      let risk = 0;
      for (let enemy = 0; enemy < 4; enemy++) {
        const cost = costs[enemy * 81 + square]!;
        if (cost && foes & (1 << enemy)) {
          const loss = guarded
            ? weights.guardedLoss * Math.max(0, value - cost)
            : weights.unguardedLoss * value;
          risk = Math.max(risk, loss * urgency[order[enemy]!]!);
        }
      }
      if (turn === owner) risk *= weights.ownTurnRisk;
      assets[owner]! -= risk * weights.totalRisk;
      worst[owner] = Math.max(worst[owner]!, risk);
    }
    for (let side = 0; side < 4; side++) {
      if (!(active & (1 << side))) continue;
      assets[side]! -= worst[side]! * weights.worstRisk;
      const hand = state.hands[sides[side]!];
      for (const [index, kind] of handPieceKinds.entries())
        assets[side]! += hand[kind] * handValues[index]!;
      if (checks & (1 << side)) assets[side]! -= weights.check;
      const king = kings[side]!;
      if (king < 0) continue;
      let escapes = 0;
      for (const square of neighbors[king]!) {
        let threatened = false;
        for (let enemy = 0; enemy < 4; enemy++) {
          if (enemies[side]! & (1 << enemy) && costs[enemy * 81 + square]) threatened = true;
        }
        if (threatened) assets[side]! -= weights.threatenedEscape;
        else if (!board[square] || enemies[side]! & (1 << board[square]!.owner)) escapes++;
        if (costs[side * 81 + square]) assets[side]! += weights.defendedEscape;
      }
      if (!escapes) assets[side]! -= weights.trappedKing;
    }
    if (state.mode === "doubles") {
      const advantage = assets[0]! + assets[2]! - assets[1]! - assets[3]!;
      return [advantage, -advantage, advantage, -advantage];
    }
    return sides.map((side, index) => {
      if (!(active & (1 << index)))
        return -(state.eliminations.find((entry) => entry.side === side)!.rank! - 1) * rankValue;
      let sum = 0;
      let strongest = -Infinity;
      for (let enemy = 0; enemy < 4; enemy++) {
        if (!(enemies[index]! & (1 << enemy))) continue;
        sum += assets[enemy]!;
        strongest = Math.max(strongest, assets[enemy]!);
      }
      return (
        weights.elimination * (4 - distance) +
        assets[index]! -
        (weights.meanOpponent * sum) / Math.max(1, distance - 1) -
        weights.strongestOpponent * (strongest === -Infinity ? 0 : strongest)
      );
    });
  };
}
