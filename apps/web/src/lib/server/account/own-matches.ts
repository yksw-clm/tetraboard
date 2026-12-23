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

// 大会の局を数える条件もここに足す（ADR 0176 の決定 1）。
export function countedMatch(alias: string): string {
  return `(${alias}.rated = 1 OR NOT EXISTS (SELECT 1 FROM match_players cpu WHERE cpu.match_id = ${alias}.id AND cpu.kind = 'cpu'))`;
}
