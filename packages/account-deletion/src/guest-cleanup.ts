// ADR 0157 決定 1・5。別名と時刻のパラメータは呼び出し側で固定した SQL 断片を渡す。

// 期限が来れば消える行がなくても残す条件（作った時刻、記録、画像、ログイン手段、統合先）。
function lastingGuest(
  alias: string,
  now: string,
  since: string,
  hasTournamentPoints = true,
  hasTournamentResults = true,
): string {
  return `
    ${alias}.created_at > ${since} AND ${alias}.created_at <= ${now} - 86400000
    AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM match_players WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM rating_changes WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM ratings WHERE account_id = ${alias}.id)
    ${hasTournamentPoints ? `AND NOT EXISTS (SELECT 1 FROM tournament_points WHERE account_id = ${alias}.id)` : ""}
    ${hasTournamentResults ? `AND NOT EXISTS (SELECT 1 FROM tournament_results WHERE account_id = ${alias}.id)` : ""}
    AND NOT EXISTS (SELECT 1 FROM legacy_tournament_results WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM avatar_images WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM cover_images WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM account_merges WHERE target_account_id = ${alias}.id)
  `;
}

/** 片付けで消すゲスト。期限切れのセッションの行が残っていても消さない。 */
export function removableGuest(alias: string, now: string, since: string): string {
  return `
    ${lastingGuest(alias, now, since)}
    AND NOT EXISTS (SELECT 1 FROM sessions WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM open_room_seats WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM rated_entries WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM playing_seats WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM reports WHERE reporter_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM reports WHERE target_account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM moderation_actions WHERE target_kind = 'account' AND target_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM account_suspensions WHERE account_id = ${alias}.id)
    AND NOT EXISTS (SELECT 1 FROM feedback WHERE account_id = ${alias}.id)
  `;
}

/**
 * D1 を戻したときに、戻した時点から書き出しまでに片付けられたかもしれないゲスト。
 * 戻した時点では、期限切れのセッション、通報、運営の操作、利用停止、フィードバック、席の行が
 * まだ残っていて、書き出しまでに期限で消えたかもしれないので、それらは見ない。
 * 書き出しの時刻に有効なセッションがある人と、期限で消えない行がある人は外さない。
 */
export function restoredGuest(
  alias: string,
  exportedAt: string,
  since: string,
  hasTournamentPoints = true,
  hasTournamentResults = true,
): string {
  return `
    ${lastingGuest(alias, exportedAt, since, hasTournamentPoints, hasTournamentResults)}
    AND NOT EXISTS (
      SELECT 1 FROM sessions WHERE account_id = ${alias}.id AND expires_at > ${exportedAt}
    )
  `;
}
