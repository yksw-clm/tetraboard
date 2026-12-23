import type { GameDefinition, GameTypes } from "@tetraboard/game-core";

/**
 * CPU 付きの規則の入口（ADR 0061 の決定 1、2）。練習の画面と CPU の Worker だけが読み込む。
 * 棋譜の再生などが使う `#lib/games/rules.ts` には CPU を入れず、将棋の CPU を画面の bundle に入れない
 * ADR 0056 の決定 6 は、ここ 1 か所だけを例外にする。どれも遅延読み込みで、練習の画面を開くまで取得しない。
 */
type Loader = () => Promise<GameDefinition<GameTypes>>;

function loader<T extends GameTypes>(load: () => Promise<GameDefinition<T>>): Loader {
  return load as unknown as Loader;
}

// SSR のビルドでは表ごと消し、サーバーの出力に CPU 付きの規則のチャンクを作らない（ADR 0061 の決定 1）。
const loaders: ReadonlyMap<string, Loader> = import.meta.env.SSR
  ? new Map()
  : new Map([
      [
        "four-gomoku",
        loader(() => import("@tetraboard/four-gomoku/game").then((m) => m.fourGomoku)),
      ],
      [
        "four-reversi",
        loader(() => import("@tetraboard/four-reversi/game").then((m) => m.fourReversi)),
      ],
      ["four-shogi", loader(() => import("@tetraboard/four-shogi").then((m) => m.fourShogi))],
      ["gomoku", loader(() => import("@tetraboard/gomoku/game").then((m) => m.gomoku))],
      ["reversi", loader(() => import("@tetraboard/reversi").then((m) => m.reversi))],
      // oxlint-disable-next-line eslint/no-restricted-imports -- 練習でだけ CPU 付きの将棋を読み込む（ADR 0061 の決定 1）。
      ["shogi", loader(() => import("@tetraboard/shogi").then((m) => m.shogi))],
    ]);

/** CPU 付きの規則を読み込む。練習できないゲームなら undefined。 */
export async function loadPracticeRules(
  gameId: string,
): Promise<GameDefinition<GameTypes> | undefined> {
  const game = await loaders.get(gameId)?.();
  return game?.cpu ? game : undefined;
}
