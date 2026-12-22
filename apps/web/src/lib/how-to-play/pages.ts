import type { LobbyGame } from "#lib/lobby/catalog.ts";

export type RulesGameId = LobbyGame["id"];

export function rulesPath(gameId: RulesGameId) {
  return `/games/${gameId}/rules`;
}

const copy = {
  "four-shogi": {
    title: "四人将棋のルールと遊び方｜駒の動き・王手の順番・三人攻撃禁止 | TetraBoard",
    description:
      "9×9の盤を4人で囲む四人将棋の遊び方を、初期配置や駒の動きの図で解説します。成りや持ち駒、王手を受けたときの手番、脱落した王の扱い、三人攻撃禁止の条件、シングルスとダブルスの勝敗がわかります。",
  },
  "four-reversi": {
    title: "四人リバーシのルールと遊び方｜4色の挟み方・全滅手の禁止・ダブルス | TetraBoard",
    description:
      "黒・白・赤・青の4色で遊ぶ四人リバーシのルールを盤の図で解説します。色が混ざった列の返し方、継続中の人の石をゼロにする全滅手の禁止、自動パス、シングルスの順位とダブルスの勝敗がわかります。",
  },
  "four-gomoku": {
    title: "四人五目並べのルールと遊び方｜4色で五連・勝ち抜けの順位・ダブルス | TetraBoard",
    description:
      "15×15の盤に黒・白・赤・青の順で石を打つ四人五目並べの遊び方です。5つ以上の石をつなぐ図と順位の例で、シングルスの勝ち抜け、味方2色をつなぐダブルス、脱落や満盤のときの決着を解説します。",
  },
  shogi: {
    title: "将棋のルールと遊び方｜駒の動き・成り・禁じ手・入玉宣言 | TetraBoard",
    description:
      "先手と後手が9×9の盤で指す将棋のルールを、初期配置と駒の動きの図で解説します。駒の成り方や持ち駒の打ち方、二歩と打ち歩詰め、詰みと千日手、持将棋と入玉宣言の点数の数え方がわかります。",
  },
  reversi: {
    title: "リバーシのルールと遊び方｜石の挟み方・パス・勝ち負け | TetraBoard",
    description:
      "8×8の盤で黒と白が交互に打つリバーシの遊び方を図で解説します。最初の石の置き方、打てるマス、縦・横・斜めに挟んだ石の返し方、自動パスが起きる条件、石の数で勝ち負けを決める方法がわかります。",
  },
  gomoku: {
    title: "五目並べのルールと遊び方｜五連で勝ち・黒の禁手（三三・四四・長連） | TetraBoard",
    description:
      "黒と白が15×15の交点に石を打つ五目並べのルールを解説します。黒のちょうど五連と白の5つ以上の連、黒に適用される三三・四四・長連の禁手を図で確認でき、満盤や打てる点がない場合の決着もわかります。",
  },
} satisfies Record<RulesGameId, { title: string; description: string }>;

export const howToPlayPages = (Object.keys(copy) as RulesGameId[]).map((gameId) => ({
  gameId,
  path: rulesPath(gameId),
  ...copy[gameId],
}));
