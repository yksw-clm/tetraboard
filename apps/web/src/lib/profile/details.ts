import { graphemeLength, parsePlainText } from "@tetraboard/realtime-api";
import { lobbyGames } from "../lobby/catalog.ts";

export const PROFILE_MESSAGE_MAX = 30;
export const FAVORITE_GAMES_MAX = 3;
export const messageLength = graphemeLength;

export type ProfileDetails = { message: string | null; favoriteGames: string[] };

export function parseProfileMessage(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (typeof value !== "string") return undefined;
  if (value.trim() === "") return null;
  return parsePlainText(value, PROFILE_MESSAGE_MAX) ?? undefined;
}

function orderedGames(ids: readonly unknown[]): string[] {
  return lobbyGames.filter(({ id }) => ids.includes(id)).map(({ id }) => id);
}

export function parseFavoriteGames(value: unknown): string[] | undefined {
  if (!Array.isArray(value) || value.length > FAVORITE_GAMES_MAX) return undefined;
  const games = orderedGames(value);
  return games.length === value.length ? games : undefined;
}

export function readProfileMessage(stored: string | null | undefined): string | null {
  return parseProfileMessage(stored) ?? null;
}

export function readFavoriteGames(stored: string | null | undefined): string[] {
  if (stored == null) return [];
  try {
    const value: unknown = JSON.parse(stored);
    return Array.isArray(value) ? orderedGames(value).slice(0, FAVORITE_GAMES_MAX) : [];
  } catch {
    return [];
  }
}
