import { pieces, wood } from "@tetraboard/shogi-ui/assets";
import type { GameEntry } from "#lib/room/game-view.ts";
import FourShogiRoom from "./four-shogi/FourShogiRoom.svelte";
import { title } from "./four-shogi/presentation";

const games = new Map<string, GameEntry>([
  ["four-shogi", { title, preload: [wood, pieces], component: FourShogiRoom }],
]);

export function gameEntry(gameId: string) {
  return games.get(gameId);
}
