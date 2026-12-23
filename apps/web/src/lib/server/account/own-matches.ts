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

// 全席を結んだ集計と、1 局 1 行の問い合わせで同じ局を数える。
// 大会の局を数える条件は両方の SQL と席の判定に足す（ADR 0176 の決定 1）。
export function countedMatchAggregate(match: string, seat: string): string {
  return `(MAX(${match}.rated) = 1 OR MAX(${seat}.kind = 'cpu') = 0)`;
}

export function countedMatch(alias: string): string {
  return `(${alias}.rated = 1 OR NOT EXISTS (SELECT 1 FROM match_players cpu WHERE cpu.match_id = ${alias}.id AND cpu.kind = 'cpu'))`;
}

/** 詳しい戦績は読み出した全席から同じ条件で数える。 */
export function countedMatchSeats(
  rated: number,
  seats: readonly { kind: "human" | "cpu" }[],
): boolean {
  return rated === 1 || seats.every(({ kind }) => kind !== "cpu");
}
