import type { MatchKind } from "#lib/records/match-kind.ts";

// 統合元は 1 段。統合で本人の席が複数になった局は、再生画面と同じく席順の最初を使う。
export function ownSeats(ended: string): string {
  return `
    SELECT match_id, MIN(seat) AS own_seat
    FROM match_players
    WHERE account_id IN (
      SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
    ) AND ${ended}
    GROUP BY match_id
  `;
}

// 人どうしの対局、レート戦、大会の局を数える（ADR 0176 決定 1）。
export function countedMatchAggregate(match: string): string {
  return `MAX(${match}.kind <> 'cpu') = 1`;
}

export function countedMatch(alias: string): string {
  return `(${alias}.kind <> 'cpu')`;
}

// 全員が同じ順位の局は引き分けで、勝ちにも 1 位にも数えない（ADR 0212）。
// 席ごとに集めた行で使う形と、ある席の行から確かめる形。TS では allSameRank。
export function drawnMatchAggregate(players: string): string {
  return `MIN(${players}.rank) = MAX(${players}.rank)`;
}

export function drawnMatch(player: string): string {
  return `NOT EXISTS (SELECT 1 FROM match_players rival WHERE rival.match_id = ${player}.match_id AND rival.rank <> ${player}.rank)`;
}

export function countedKind(kind: MatchKind): boolean {
  return kind !== "cpu";
}
