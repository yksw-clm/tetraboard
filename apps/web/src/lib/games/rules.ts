import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import { isAutomaticEvent as fourGomokuAutomatic } from "./four-gomoku/presentation";
import { isAutomaticEvent as fourReversiAutomatic } from "./four-reversi/presentation";
import { isAutomaticEvent as fourShogiAutomatic } from "./four-shogi/presentation";
import { isAutomaticEvent as gomokuAutomatic } from "./gomoku/presentation";
import { isAutomaticEvent as reversiAutomatic } from "./reversi/presentation";
import { isAutomaticEvent as shogiAutomatic } from "./shogi/presentation";

type Rules = {
  load: () => Promise<GameDefinition<GameTypes>>;
  isAutomaticEvent: (event: { type: string }) => boolean;
};

function rules<T extends GameTypes>(
  load: () => Promise<GameDefinition<T>>,
  isAutomaticEvent: Rules["isAutomaticEvent"],
): Rules {
  // 棋譜の設定と出来事は、保存したゲームの規則だけに渡す。
  return { load: () => load() as unknown as Promise<GameDefinition<GameTypes>>, isAutomaticEvent };
}

// 画面が盤や色だけを参照するパッケージでは、規則の入口を分けて遅延読み込みを保つ。
const games = new Map<string, Rules>([
  [
    "four-gomoku",
    rules(
      () => import("@tetraboard/four-gomoku/game").then((m) => m.fourGomoku),
      fourGomokuAutomatic,
    ),
  ],
  [
    "four-reversi",
    rules(
      () => import("@tetraboard/four-reversi/game").then((m) => m.fourReversi),
      fourReversiAutomatic,
    ),
  ],
  [
    "four-shogi",
    rules(() => import("@tetraboard/four-shogi").then((m) => m.fourShogi), fourShogiAutomatic),
  ],
  ["gomoku", rules(() => import("@tetraboard/gomoku/game").then((m) => m.gomoku), gomokuAutomatic)],
  ["reversi", rules(() => import("@tetraboard/reversi").then((m) => m.reversi), reversiAutomatic)],
  ["shogi", rules(() => import("@tetraboard/shogi").then((m) => m.shogi), shogiAutomatic)],
]);

export function gameRules(gameId: string) {
  return games.get(gameId);
}
