import { pieces, wood } from "@tetraboard/shogi-ui/assets";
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

const games = new Map<string, GameEntry>([
  ["four-reversi", { shape: fourReversiShape, preload: [], component: FourReversiRoom }],
  ["four-gomoku", { shape: fourGomokuShape, preload: [], component: FourGomokuRoom }],
  ["four-shogi", { shape, preload: [wood, pieces], component: FourShogiRoom }],
  ["gomoku", { shape: gomokuShape, preload: [], component: GomokuRoom }],
  ["reversi", { shape: reversiShape, preload: [], component: ReversiRoom }],
  ["shogi", { shape: shogiShape, preload: [wood, pieces], component: ShogiRoom }],
]);

/** 表にあるゲームの ID。形と GameView の一致のテストで、すべてのゲームを回すのに使う。 */
export function gameIds() {
  return [...games.keys()];
}

export function gameEntry(gameId: string) {
  return games.get(gameId);
}
