import type { TimeControl } from "@tetraboard/game-core";

export type LobbyMode = "singles" | "doubles";

const singles = ["singles"] as const;
const both = ["singles", "doubles"] as const;

/**
 * ロビーに並べる 6 ゲーム（ADR 0030 の決定 2）。`fixed` は、作成のシートで選ばせない
 * ゲームごとの設定。四人将棋の三人攻撃禁止と、五目並べの禁手（黒だけ、ADR 0024）は有効にする。
 */
export const lobbyGames = [
  {
    id: "four-shogi",
    name: "四人将棋",
    seats: 4,
    modes: both,
    canAddCpu: true,
    fixed: { threePlayerAttackProhibited: true },
  },
  { id: "four-reversi", name: "四人リバーシ", seats: 4, modes: both, canAddCpu: true, fixed: {} },
  {
    id: "gomoku",
    name: "五目並べ",
    seats: 2,
    modes: singles,
    canAddCpu: false,
    fixed: { forbiddenRules: true },
  },
  { id: "shogi", name: "将棋", seats: 2, modes: singles, canAddCpu: false, fixed: {} },
  { id: "reversi", name: "リバーシ", seats: 2, modes: singles, canAddCpu: false, fixed: {} },
  { id: "four-gomoku", name: "四人五目並べ", seats: 4, modes: both, canAddCpu: false, fixed: {} },
] as const;

export type LobbyGame = (typeof lobbyGames)[number];

export function lobbyGame(id: string) {
  return lobbyGames.find((game) => game.id === id);
}

/** 作成のシートで選んだ値と、ゲームの固定の設定を合わせる。モードはモードのあるゲームにだけ入れる。 */
export function lobbySettings(game: LobbyGame, mode: LobbyMode, timeControl: TimeControl) {
  return { ...game.fixed, ...(game.modes.length > 1 ? { mode } : {}), timeControl };
}
