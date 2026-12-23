import type { LobbyMode } from "#lib/lobby/catalog.ts";
import type { MatchPlayer, MatchResult } from "#lib/mypage/records.ts";
import type { GameMatchKind } from "./match-kind.ts";

export type GameMatchPlayer = MatchPlayer & { result: MatchResult; viewer?: true };

export type GameMatch = {
  publicId: string;
  endedAt: number;
  kind: GameMatchKind;
  moves: number | null;
  mode: LobbyMode;
  players: GameMatchPlayer[];
};

export type GameMatchPage = { matches: GameMatch[]; before: string | null };
