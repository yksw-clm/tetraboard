import type { LobbyGame, LobbyMode } from "#lib/lobby/catalog.ts";
import { cpuOptions } from "#lib/games/shared/presentation.ts";

export const practiceTimeControl = { mainMs: 600_000, byoyomiMs: 30_000 } as const;

/** シートに並べる強さ。値と順はカタログ（ゲームの `cpu.levels` と同じ）から、言葉はルームの CPU と同じものを使う。 */
export function practiceLevels(game: LobbyGame) {
  return cpuOptions(game.practice.levels);
}
export const practiceSides = ["random", "first", "second"] as const;
export type PracticeOptions = {
  level: unknown;
  side: (typeof practiceSides)[number];
  mode: LobbyMode;
};

export function parseOptions(value: unknown, game: LobbyGame): PracticeOptions | null {
  const levels: readonly unknown[] = game.practice.levels;
  if (
    !value ||
    typeof value !== "object" ||
    !("level" in value) ||
    !("side" in value) ||
    !("mode" in value)
  )
    return null;
  const { level, side, mode } = value;
  if (!levels.includes(level)) return null;
  if (side !== "random" && !((side === "first" || side === "second") && "sides" in game.practice))
    return null;
  if (mode !== "singles" && !(mode === "doubles" && game.modes.length > 1)) return null;
  return { level, side, mode };
}

function key(gameId: string) {
  return `tetraboard:practice-options:${gameId}`;
}

export function readOptions(game: LobbyGame): PracticeOptions {
  try {
    const options = parseOptions(JSON.parse(localStorage.getItem(key(game.id)) ?? "null"), game);
    if (options) return options;
  } catch {
    // 読めないときは初期値で開く。
  }
  return defaultOptions(game);
}

export function defaultOptions(game: LobbyGame): PracticeOptions {
  return { level: game.practice.levels[0], side: "random", mode: "singles" };
}

export function writeOptions(gameId: string, options: PracticeOptions) {
  try {
    localStorage.setItem(key(gameId), JSON.stringify(options));
  } catch {
    // 選んだ値で対局は始められる。
  }
}
