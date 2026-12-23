import { lobbyGame } from "#lib/lobby/catalog.ts";

export const matchKinds = ["rated", "tournament", "human", "cpu"] as const;
export type MatchKind = (typeof matchKinds)[number];
export type GameMatchKind = Exclude<MatchKind, "cpu">;
export const gameMatchKinds = matchKinds.filter((kind) => kind !== "cpu");

export const matchKindLabels: Record<MatchKind, string> = {
  rated: "レート戦",
  tournament: "大会",
  human: "対人戦",
  cpu: "CPU 戦",
};

export type MatchFilter = { kind?: MatchKind; game?: string };

export function matchFilter(params: URLSearchParams): MatchFilter {
  const kind = matchKinds.find((value) => value === params.get("kind"));
  const game = lobbyGame(params.get("game") ?? "")?.id;
  return { ...(kind && { kind }), ...(game && { game }) };
}

export function gameMatchKind(value: string | null): GameMatchKind | undefined {
  return gameMatchKinds.find((kind) => kind === value);
}

export function emptyMatches({ kind, game }: MatchFilter): string {
  const label = game && lobbyGame(game)?.name;
  const prefix = [label, kind && matchKindLabels[kind]].filter(Boolean).join("の");
  return prefix ? `${prefix}の対局はまだありません。` : "まだ対局がありません。";
}
