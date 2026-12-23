import { findGame } from "../../apps/realtime/src/games.ts";
import { legalMoves as gomokuMoves, type GomokuView } from "@tetraboard/gomoku";
import { legalMoves as fourGomokuMoves, type FourGomokuView } from "@tetraboard/four-gomoku";
import type { RoomSnapshot } from "@tetraboard/realtime-api";
import type { GameId } from "./config.ts";

function pick<T>(items: readonly T[]) {
  return items[Math.floor(Math.random() * items.length)];
}

export function chooseMove(gameId: GameId, snapshot: RoomSnapshot) {
  if (snapshot.yourSeat === null) return null;
  switch (gameId) {
    case "shogi":
    case "four-shogi":
      return pick((snapshot.game as { legalActions: readonly unknown[] }).legalActions) ?? null;
    case "reversi":
    case "four-reversi":
    case "gomoku":
    case "four-gomoku": {
      const moves =
        gameId === "gomoku"
          ? gomokuMoves(snapshot.game as GomokuView)
          : gameId === "four-gomoku"
            ? fourGomokuMoves(snapshot.game as FourGomokuView)
            : (snapshot.game as { legalMoves: readonly { x: number; y: number }[] }).legalMoves;
      const move = pick(moves);
      if (move) return { type: "place", x: move.x, y: move.y };
      break;
    }
  }
  const cpu = findGame(gameId)?.cpu;
  return cpu?.choose(snapshot.game, snapshot.yourSeat, cpu.levels[0], Math.random) ?? null;
}
