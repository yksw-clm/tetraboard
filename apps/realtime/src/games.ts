import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { fourShogi } from "@tetraboard/four-shogi";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";

export type AnyGame = GameDefinition<GameTypes>;

function registerGame<T extends GameTypes>(def: GameDefinition<T>): AnyGame {
  // ルームは設定、状態、操作、出来事を同じゲームの定義にだけ渡す。
  return def as unknown as AnyGame;
}

const games = new Map(
  [
    registerGame(reversi),
    registerGame(gomoku),
    registerGame(shogi),
    registerGame(fourShogi),
    registerGame(fourReversi),
    registerGame(fourGomoku),
  ].map((game) => [game.id, game]),
);

export function findGame(id: string): AnyGame | null {
  return games.get(id) ?? null;
}

export function listGames(): readonly AnyGame[] {
  return [...games.values()];
}
