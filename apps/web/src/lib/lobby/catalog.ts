import type { TimeControl } from "@tetraboard/game-core";

export type LobbyMode = "singles" | "doubles";

const singles = ["singles"] as const;
const both = ["singles", "doubles"] as const;

/**
 * 練習対局のシートで選ぶ値（ADR 0061 の決定 6）。`levels` はゲームの `cpu.levels` と同じ順・同じ値で、
 * 一致はテストで確かめる。画面とサーバーで CPU の規則を読み込まずにシートを出すため、ここに持つ。
 * `sides` は 2 人用の手番の呼び名（先手、後手の順）。4 人用は席をおまかせで決めるので持たない。
 */
const levels = [1, 2, 3] as const;
const shogiSides = { first: "先手", second: "後手" } as const;
const stoneSides = { first: "黒（先手）", second: "白（後手）" } as const;

/**
 * ロビーに並べる 6 ゲーム（ADR 0030 の決定 2）。`fixed` は、作成のシートで選ばせない
 * ゲームごとの設定。五目並べの禁手（黒だけ、ADR 0024）は有効にする。
 */
export const lobbyGames = [
  {
    id: "four-shogi",
    rating: "skill",
    name: "四人将棋",
    seats: 4,
    modes: both,
    canAddCpu: true,
    fixed: {},
    practice: { levels },
  },
  {
    id: "four-reversi",
    rating: "skill",
    name: "四人リバーシ",
    seats: 4,
    modes: both,
    canAddCpu: true,
    fixed: {},
    practice: { levels },
  },
  {
    id: "gomoku",
    rating: "none",
    name: "五目並べ",
    seats: 2,
    modes: singles,
    canAddCpu: true,
    fixed: { forbiddenRules: true },
    practice: { levels, sides: stoneSides },
  },
  {
    id: "shogi",
    rating: "elo",
    name: "将棋",
    seats: 2,
    modes: singles,
    canAddCpu: true,
    fixed: {},
    practice: { levels, sides: shogiSides },
  },
  {
    id: "reversi",
    rating: "elo",
    name: "リバーシ",
    seats: 2,
    modes: singles,
    canAddCpu: true,
    fixed: {},
    practice: { levels, sides: stoneSides },
  },
  {
    id: "four-gomoku",
    rating: "none",
    name: "四人五目並べ",
    seats: 4,
    modes: both,
    canAddCpu: true,
    fixed: {},
    practice: { levels },
  },
] as const;

export type LobbyGame = (typeof lobbyGames)[number];

export function lobbyGame(id: string) {
  return lobbyGames.find((game) => game.id === id);
}

/** 作成のシートで選んだ値と、ゲームの固定の設定を合わせる。モードはモードのあるゲームにだけ入れる。 */
export function lobbySettings(
  game: LobbyGame,
  mode: LobbyMode,
  timeControl: TimeControl,
  threePlayerAttackProhibited = true,
) {
  return {
    ...game.fixed,
    ...(game.modes.length > 1 ? { mode } : {}),
    ...(game.id === "four-shogi" ? { threePlayerAttackProhibited } : {}),
    timeControl,
  };
}
