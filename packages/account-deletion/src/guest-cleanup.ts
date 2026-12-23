// ADR 0157 決定 1。別名と時刻のパラメータは呼び出し側で固定した SQL 断片を渡す。
export function removableGuest(alias: string, now: string, since: string): string {
  return `
    ${alias}.created_at > ${since} AND ${alias}.created_at <= ${now} - 86400000
    AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM match_players WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM rating_changes WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM ratings WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM legacy_tournament_results WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM open_room_seats WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM rated_entries WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM reports WHERE target_account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM moderation_actions WHERE target_kind = 'account' AND target_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM account_suspensions WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM feedback WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM avatar_images WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM cover_images WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM account_merges WHERE target_account_id = ${alias}.id)
  `;
}
