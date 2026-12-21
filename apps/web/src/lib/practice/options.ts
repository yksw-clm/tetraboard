import type { LobbyGame, LobbyMode } from "#lib/lobby/catalog.ts";
import { cpuOptions } from "#lib/games/shared/presentation.ts";

export const practiceLevels = cpuOptions([1, 2, 3]);
export const practiceSides = ["random", "first", "second"] as const;
export type PracticeOptions = {
  level: unknown;
  side: (typeof practiceSides)[number];
  mode: LobbyMode;
};

export function parseOptions(
  value: unknown,
  game: LobbyGame,
  levels: readonly unknown[],
): PracticeOptions | null {
  if (
    !value ||
    typeof value !== "object" ||
    !("level" in value) ||
    !("side" in value) ||
    !("mode" in value)
  )
    return null;
  const { level, side, mode } = value;
  if (!levels.includes(level) || (side !== "random" && side !== "first" && side !== "second"))
    return null;
  if (mode !== "singles" && !(mode === "doubles" && game.modes.length > 1)) return null;
  return { level, side, mode };
}

function key(gameId: string) {
  return `tetraboard:practice-options:${gameId}`;
}

export function readOptions(game: LobbyGame, levels: readonly unknown[]): PracticeOptions {
  try {
    const options = parseOptions(
      JSON.parse(localStorage.getItem(key(game.id)) ?? "null"),
      game,
      levels,
    );
    if (options) return options;
  } catch {
    // 読めないときは初期値で開く。
  }
  return { level: levels[0], side: "random", mode: "singles" };
}

export function writeOptions(gameId: string, options: PracticeOptions) {
  try {
    localStorage.setItem(key(gameId), JSON.stringify(options));
  } catch {
    // 選んだ値で対局は始められる。
  }
}
