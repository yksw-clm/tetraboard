import { fourGomoku } from "@tetraboard/four-gomoku";
import { fourReversi } from "@tetraboard/four-reversi";
import { ratedCpu as fourReversiRatedCpu } from "@tetraboard/four-reversi/rated-cpu";
import { fourShogi } from "@tetraboard/four-shogi";
import { ratedCpu as fourShogiRatedCpu } from "@tetraboard/four-shogi/rated-cpu";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { gomoku } from "@tetraboard/gomoku";
import { reversi } from "@tetraboard/reversi";
import { shogi } from "@tetraboard/shogi";
import { reversiRatedCpu } from "./rated/reversi-engine.ts";
import { ratedCpu as shogiRatedCpu } from "@tetraboard/shogi/rated-cpu";

export type AnyGame = GameDefinition<GameTypes>;

function registerGame<T extends GameTypes>(
  def: GameDefinition<T>,
  ratedCpu?: NoInfer<GameDefinition<T>["ratedCpu"]>,
): AnyGame {
  // ルームは設定、状態、操作、出来事を同じゲームの定義にだけ渡す。
  return (ratedCpu ? { ...def, ratedCpu } : def) as unknown as AnyGame;
}

const games = new Map(
  [
    registerGame(reversi, reversiRatedCpu),
    registerGame(gomoku),
    registerGame(shogi, shogiRatedCpu),
    registerGame(fourShogi, fourShogiRatedCpu),
    registerGame(fourReversi, fourReversiRatedCpu),
    registerGame(fourGomoku),
  ].map((game) => [game.id, game]),
);

export function findGame(id: string): AnyGame | null {
  return games.get(id) ?? null;
}

export function listGames(): readonly AnyGame[] {
  return [...games.values()];
}
