import { attackedPositions, inBounds, pieces } from "../engine/board.ts";
import {
  areEnemies,
  getActiveSides,
  handPieceKinds,
  sides,
  teamForSide,
  type FourShogiState,
  type Piece,
  type PieceKind,
  type Position,
  type Side,
} from "../engine/types.ts";

type Scores = Record<Side, number>;
const pieceValues: Record<PieceKind, number> = {
  king: 0,
  rook: 900,
  gold: 520,
  silver: 450,
  pawn: 100,
};
const promotedValues: Partial<Record<PieceKind, number>> = { rook: 1150, silver: 520, pawn: 480 };
const rankValue = 1_000_000;

export function pieceValue(piece: Piece): number {
  return (piece.promoted ? promotedValues[piece.kind] : undefined) ?? pieceValues[piece.kind];
}

function bySide<T>(create: () => T): Record<Side, T> {
  return { south: create(), west: create(), north: create(), east: create() };
}

function squareIndex({ x, y }: Position): number {
  return y * 9 + x;
}

export function evaluate(state: FourShogiState, riskWeight: number): Scores {
  const scores = bySide(() => 0);
  if (state.status === "finished") {
    const result = state.result;
    if (result.mode === "singles") {
      const winners = result.standings.filter(({ rank }) => rank === 1).length;
      for (const { side, rank } of result.standings) {
        scores[side] = rank === 1 ? rankValue / winners : -(rank - 1) * rankValue;
      }
    } else if (result.winner !== null) {
      for (const side of sides)
        scores[side] = result.winner === teamForSide(side) ? rankValue : -rankValue;
    }
    return scores;
  }

  const active = getActiveSides(state);
  const all = pieces(state.board).filter(({ piece }) => active.includes(piece.side));
  const attacks = bySide(() => new Uint8Array(81));
  const cheapest = bySide(() => new Float64Array(81).fill(Infinity));
  const assets = bySide(() => 0);
  const kingDanger = bySide(() => 0);
  const kings: Partial<Record<Side, Position>> = {};

  for (const { piece, position } of all) {
    const value = pieceValue(piece);
    const destinations = attackedPositions(state.board, piece, position);
    assets[piece.side] += value;
    if (piece.kind === "king") kings[piece.side] = position;
    else assets[piece.side] += 2 * destinations.length;
    const counts = attacks[piece.side];
    const costs = cheapest[piece.side];
    for (const destination of destinations) {
      const index = squareIndex(destination);
      counts[index] = counts[index]! + 1;
      costs[index] = Math.min(costs[index]!, piece.kind === "king" ? 5000 : value);
    }
  }

  const turnIndex = active.indexOf(state.turn);
  const urgency = [1, 0.6, 0.45, 0.35];
  for (const side of active) {
    for (const kind of handPieceKinds)
      assets[side] += state.hands[side][kind] * pieceValues[kind] * 1.1;
    const enemies = active.filter((other) => areEnemies(state.mode, side, other));
    const friends = active.filter((other) => !areEnemies(state.mode, side, other));
    let worstRisk = 0;
    for (const { piece, position } of all) {
      if (piece.side !== side || piece.kind === "king") continue;
      const index = squareIndex(position);
      const guarded = friends.some((friend) => attacks[friend][index]! > 0);
      const value = pieceValue(piece);
      let risk = 0;
      for (const enemy of enemies) {
        if (!attacks[enemy][index]) continue;
        const distance = (active.indexOf(enemy) - turnIndex + active.length) % active.length;
        const loss = guarded ? Math.max(0, value - cheapest[enemy][index]!) : value;
        risk = Math.max(risk, loss * urgency[distance]!);
      }
      if (state.turn === side) risk *= 0.15;
      worstRisk = Math.max(worstRisk, risk);
      assets[side] -= risk * 0.25 * riskWeight;
    }
    assets[side] -= worstRisk * 0.5 * riskWeight;

    const king = kings[side];
    if (!king) continue;
    let danger = 0;
    let escapes = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const square = { x: king.x + dx, y: king.y + dy };
        if (!inBounds(square)) continue;
        const index = squareIndex(square);
        const hits = enemies.reduce((sum, enemy) => sum + attacks[enemy][index]!, 0);
        if (dx === 0 && dy === 0) {
          if (hits > 0) danger += 250;
          continue;
        }
        if (hits > 0) danger += 30 * hits;
        else {
          const occupant = state.board[square.y]![square.x];
          if (!occupant || (occupant.kind !== "king" && !friends.includes(occupant.side)))
            escapes++;
        }
        if (friends.some((friend) => attacks[friend][index]! > 0)) assets[side] += 8;
      }
    }
    if (escapes === 0) danger += 60;
    kingDanger[side] = danger;
    assets[side] -= danger;
  }

  if (state.mode === "doubles") {
    const southNorth = assets.south + assets.north - Math.max(kingDanger.south, kingDanger.north);
    const westEast = assets.west + assets.east - Math.max(kingDanger.west, kingDanger.east);
    const advantage = southNorth - westEast;
    return { south: advantage, north: advantage, west: -advantage, east: -advantage };
  }

  for (const { side, rank } of state.eliminations) scores[side] = -((rank ?? 4) - 1) * rankValue;
  for (const side of active) {
    const opponents = active.filter((other) => other !== side).map((other) => assets[other]);
    const average =
      opponents.reduce((sum, value) => sum + value, 0) / Math.max(1, opponents.length);
    const strongest = opponents.length === 0 ? 0 : Math.max(...opponents);
    scores[side] = 4000 * (4 - active.length) + assets[side] - 0.5 * (average + strongest);
  }
  return scores;
}
