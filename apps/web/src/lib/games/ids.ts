export const playableGameIds: ReadonlySet<string> = new Set([
  "four-reversi",
  "four-gomoku",
  "four-shogi",
  "gomoku",
  "reversi",
  "shogi",
]);

export function hasGame(id: string) {
  return playableGameIds.has(id);
}
