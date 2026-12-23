import type { ShogiLook } from "@tetraboard/shogi-ui/look";
import { appearanceFamily } from "#lib/appearance/families.ts";
import type { GameEntry } from "#lib/room/game-view.ts";
import FourGomokuRoom from "./four-gomoku/FourGomokuRoom.svelte";
import { shape as fourGomokuShape } from "./four-gomoku/presentation";
import FourReversiRoom from "./four-reversi/FourReversiRoom.svelte";
import { shape as fourReversiShape } from "./four-reversi/presentation";
import FourShogiRoom from "./four-shogi/FourShogiRoom.svelte";
import { shape } from "./four-shogi/presentation";
import GomokuRoom from "./gomoku/GomokuRoom.svelte";
import { shape as gomokuShape } from "./gomoku/presentation";
import ReversiRoom from "./reversi/ReversiRoom.svelte";
import { shape as reversiShape } from "./reversi/presentation";

import ShogiRoom from "./shogi/ShogiRoom.svelte";
import { shape as shogiShape } from "./shogi/presentation";

const games = new Map<string, Omit<GameEntry, "preload">>([
  ["four-reversi", { shape: fourReversiShape, component: FourReversiRoom }],
  ["four-gomoku", { shape: fourGomokuShape, component: FourGomokuRoom }],
  ["four-shogi", { shape, component: FourShogiRoom }],
  ["gomoku", { shape: gomokuShape, component: GomokuRoom }],
  ["reversi", { shape: reversiShape, component: ReversiRoom }],
  ["shogi", { shape: shogiShape, component: ShogiRoom }],
]);

/** 表にあるゲームの ID。形と GameView の一致のテストで、すべてのゲームを回すのに使う。 */
export function gameIds() {
  return [...games.keys()];
}

export function gameEntry(gameId: string) {
  return games.get(gameId);
}

export function gamePreload(gameId: string | undefined, getShogiLook: () => ShogiLook): string[] {
  if (gameId === undefined || appearanceFamily(gameId) !== "shogi") return [];
  const { board, pieces } = getShogiLook();
  return board === null ? [pieces] : [board, pieces];
}
