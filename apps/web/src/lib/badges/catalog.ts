import { lobbyGame, type LobbyGame } from "#lib/lobby/catalog.ts";
import type { MypageData } from "#lib/mypage/records.ts";

export type BadgeGameId = LobbyGame["id"];
export type BadgeKind = "games" | "wins" | "knockouts" | "perfect" | "tournaments";
export type BadgeTier = 0 | 1 | 2 | 3;
export type BadgeShow = "progress" | "earned";
export type BadgeData = Pick<MypageData, "standings" | "knockouts" | "tournaments">;

export interface BadgeDef {
  kind: BadgeKind;
  name: string;
  unit: string;
  thresholds: readonly [number, number, number];
  condition: string;
}

export interface BadgeProgress {
  def: BadgeDef;
  count: number;
  tier: BadgeTier;
  next: number | null;
}

const counted = "人どうしの対局、レート戦、大会で";

export function badgeDefs(gameId: BadgeGameId): BadgeDef[] {
  const defs: BadgeDef[] = [
    {
      kind: "games",
      name: "対局数",
      unit: "局",
      thresholds: [5, 20, 100],
      condition: counted + "対局する",
    },
    lobbyGame(gameId)?.seats === 4
      ? {
          kind: "wins",
          name: "優勝数",
          unit: "回",
          thresholds: [3, 15, 50],
          condition: counted + " 1 位になる（全員が同じ順位の引分は数えない）",
        }
      : {
          kind: "wins",
          name: "勝利数",
          unit: "回",
          thresholds: [5, 30, 100],
          condition: counted + "勝つ（引分は数えない）",
        },
  ];
  if (gameId === "four-shogi") {
    defs.push(
      {
        kind: "knockouts",
        name: "撃破数",
        unit: "人",
        thresholds: [3, 15, 50],
        condition: counted + "相手を詰ませて倒す",
      },
      {
        kind: "perfect",
        name: "完全優勝",
        unit: "回",
        thresholds: [1, 2, 3],
        condition: counted + " 3 人を全員倒して優勝する",
      },
    );
  }
  if (gameId === "four-shogi" || gameId === "four-reversi") {
    defs.push({
      kind: "tournaments",
      name: "大会参加",
      unit: "回",
      thresholds: [1, 5, 20],
      condition: "大会で対局する（同じ大会は何局指しても 1 回）",
    });
  }
  return defs;
}

export function badgeTier(
  [first, second, third]: BadgeDef["thresholds"],
  count: number,
): BadgeTier {
  if (count >= third) return 3;
  if (count >= second) return 2;
  if (count >= first) return 1;
  return 0;
}

export function badgeCounts(
  gameId: BadgeGameId,
  { standings, knockouts, tournaments }: BadgeData,
): Record<BadgeKind, number> {
  const winningResult = lobbyGame(gameId)?.seats === 4 ? 1 : "win";
  let games = 0;
  let wins = 0;
  for (const row of standings) {
    if (row.gameId !== gameId || row.mode !== "singles") continue;
    games += row.count;
    if (row.result === winningResult) wins += row.count;
  }
  const knockoutsRow =
    gameId === "four-shogi" ? knockouts.find((row) => row.gameId === gameId) : undefined;
  return {
    games,
    wins,
    knockouts: knockoutsRow?.knockouts ?? 0,
    perfect: knockoutsRow?.perfect ?? 0,
    tournaments: tournaments.find((row) => row.gameId === gameId)?.count ?? 0,
  };
}

export function badgeProgress(gameId: BadgeGameId, data: BadgeData): BadgeProgress[] {
  const counts = badgeCounts(gameId, data);
  return badgeDefs(gameId).map((def) => {
    const count = counts[def.kind];
    const tier = badgeTier(def.thresholds, count);
    return { def, count, tier, next: tier === 3 ? null : def.thresholds[tier] };
  });
}
