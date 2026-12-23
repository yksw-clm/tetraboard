export const appearanceFamilies = ["shogi", "reversi", "gomoku"] as const;
export type AppearanceFamily = (typeof appearanceFamilies)[number];
export type Appearance = Record<AppearanceFamily, string>;
export type AppearanceAccess = { appearance: Appearance; premium: boolean; canSave: boolean };

export function appearanceFamily(gameId: string): AppearanceFamily | undefined {
  if (gameId === "shogi" || gameId === "four-shogi") return "shogi";
  if (gameId === "reversi" || gameId === "four-reversi") return "reversi";
  if (gameId === "gomoku" || gameId === "four-gomoku") return "gomoku";
  return undefined;
}

export function isAppearanceFamily(family: string): family is AppearanceFamily {
  return appearanceFamilies.some((known) => known === family);
}
