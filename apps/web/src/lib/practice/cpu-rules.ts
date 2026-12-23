import type { GameDefinition, GameTypes } from "@tetraboard/game-core";

// CPU の Worker が対局のゲームの規則だけを遅延読み込みする。
type Loader = () => Promise<GameDefinition<GameTypes>>;

function loader<T extends GameTypes>(load: () => Promise<GameDefinition<T>>): Loader {
  return load as unknown as Loader;
}

const loaders: ReadonlyMap<string, Loader> = new Map([
  ["shogi", loader(() => import("./rules/shogi").then((m) => m.rules))],
  ["four-shogi", loader(() => import("./rules/four-shogi").then((m) => m.rules))],
  ["reversi", loader(() => import("./rules/reversi").then((m) => m.rules))],
  ["four-reversi", loader(() => import("./rules/four-reversi").then((m) => m.rules))],
  ["gomoku", loader(() => import("./rules/gomoku").then((m) => m.rules))],
  ["four-gomoku", loader(() => import("./rules/four-gomoku").then((m) => m.rules))],
]);

/** CPU 付きの規則を読み込む。練習できないゲームなら undefined。 */
export async function loadPracticeRules(
  gameId: string,
): Promise<GameDefinition<GameTypes> | undefined> {
  const game = await loaders.get(gameId)?.();
  return game?.cpu ? game : undefined;
}
