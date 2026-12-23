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

export function countedKind(kind: MatchKind): boolean {
  return kind !== "cpu";
}
