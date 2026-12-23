import type { DescribeStep } from "#lib/replay/moves.ts";
import type { GameDefinition, GameTypes } from "@tetraboard/game-core";
import {
  isAutomaticEvent as fourGomokuAutomatic,
  describeStep as fourGomokuDescribe,
} from "./four-gomoku/presentation";
import {
  isAutomaticEvent as fourReversiAutomatic,
  describeStep as fourReversiDescribe,
} from "./four-reversi/presentation";
import {
  isAutomaticEvent as fourShogiAutomatic,
  describeStep as fourShogiDescribe,
} from "./four-shogi/presentation";
import {
  isAutomaticEvent as gomokuAutomatic,
  describeStep as gomokuDescribe,
} from "./gomoku/presentation";
import {
  isAutomaticEvent as reversiAutomatic,
  describeStep as reversiDescribe,
} from "./reversi/presentation";
import {
  isAutomaticEvent as shogiAutomatic,
  describeStep as shogiDescribe,
} from "./shogi/presentation";

type Rules = {
  load: () => Promise<GameDefinition<GameTypes>>;
  describeStep: DescribeStep;
  isAutomaticEvent: (event: { type: string }) => boolean;
};

function rules<T extends GameTypes>(
  load: () => Promise<GameDefinition<T>>,
  isAutomaticEvent: Rules["isAutomaticEvent"],
  describeStep: DescribeStep<NoInfer<T["event"]>, NoInfer<T["view"]>>,
): Rules {
  // 棋譜の設定と出来事は、保存したゲームの規則だけに渡す。
  return {
    load: () => load() as unknown as Promise<GameDefinition<GameTypes>>,
    isAutomaticEvent,
    describeStep: describeStep as DescribeStep,
  };
}

// 画面が盤や色だけを参照するパッケージでは、規則の入口を分けて遅延読み込みを保つ。
const games = new Map<string, Rules>([
  [
    "four-gomoku",
    rules(
      () => import("@tetraboard/four-gomoku/game").then((m) => m.fourGomoku),
      fourGomokuAutomatic,
      fourGomokuDescribe,
    ),
  ],
  [
    "four-reversi",
    rules(
      () => import("@tetraboard/four-reversi/game").then((m) => m.fourReversi),
      fourReversiAutomatic,
      fourReversiDescribe,
    ),
  ],
  [
    "four-shogi",
    rules(
      () => import("@tetraboard/four-shogi/rules").then((m) => m.fourShogiRules),
      fourShogiAutomatic,
      fourShogiDescribe,
    ),
  ],
  [
    "gomoku",
    rules(
      () => import("@tetraboard/gomoku/game").then((m) => m.gomoku),
      gomokuAutomatic,
      gomokuDescribe,
    ),
  ],
  [
    "reversi",
    rules(
      () => import("@tetraboard/reversi").then((m) => m.reversi),
      reversiAutomatic,
      reversiDescribe,
    ),
  ],
  [
    "shogi",
    rules(
      () => import("@tetraboard/shogi/rules").then((m) => m.shogiRules),
      shogiAutomatic,
      shogiDescribe,
    ),
  ],
]);

export function gameRules(gameId: string) {
  return games.get(gameId);
}
