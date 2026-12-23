import { lobbyGame } from "#lib/lobby/catalog.ts";
import type { BoardTopic } from "./types";

export const boardDescription = "感想戦、質問、大会の話。だれでも読めます。";

export function boardGame(value: string | null) {
  return value === null ? null : (lobbyGame(value)?.id ?? null);
}

export function boardGameHref(path: string, game: string | null) {
  return game ? `${path}?game=${encodeURIComponent(game)}` : path;
}

export function boardTopicTitle(topic: BoardTopic): string {
  if (topic.deleted) return "削除された話題";
  if (topic.kind !== "tournament") return topic.title ?? "";
  const game = topic.gameId ? (lobbyGame(topic.gameId)?.name ?? "") : "";
  return topic.tournament ? `第${topic.tournament.number}回 ${game}大会` : `${game}大会の話題`;
}

export function boardTopicNumber(value: string) {
  if (!/^[1-9][0-9]*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}
