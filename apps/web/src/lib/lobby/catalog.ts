import type { TimeControl } from "@tetraboard/game-core";

export type LobbyMode = "singles" | "doubles";

const singles = ["singles"] as const;
const both = ["singles", "doubles"] as const;

export const lobbyGames = [
  { id: "four-shogi", name: "四人将棋", seats: 4, modes: both },
  { id: "four-reversi", name: "四人リバーシ", seats: 4, modes: both },
  { id: "gomoku", name: "五目並べ", seats: 2, modes: singles },
  { id: "shogi", name: "将棋", seats: 2, modes: singles },
  { id: "reversi", name: "リバーシ", seats: 2, modes: singles },
  { id: "four-gomoku", name: "四人五目並べ", seats: 4, modes: both },
] as const;

export type LobbyGame = (typeof lobbyGames)[number];

export function lobbyGame(id: string) {
  return lobbyGames.find((game) => game.id === id);
}

export function lobbySettings(id: LobbyGame["id"], mode: LobbyMode, timeControl: TimeControl) {
  const settings = { mode, timeControl };
  return id === "four-shogi" ? { ...settings, threePlayerAttackProhibited: true } : settings;
}
