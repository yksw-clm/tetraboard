export const NEXT_TOURNAMENT_NUMBER_SQL = `(
  SELECT coalesce(max(number), 0) + 1 FROM (
    SELECT max(number) AS number FROM tournaments
    UNION ALL
    SELECT max(number) AS number FROM legacy_tournaments
  )
)`;

// ?2 はゲーム、?3 は開始、?4 は終わり。開始と終わりが接する回は重ならない。
export const TOURNAMENT_OVERLAP_SQL =
  "game_id = ?2 AND cancelled_at IS NULL AND starts_at < ?4 AND ends_at > ?3";

// 大会の話題を作る（ADR 0175 の決定 5）。?1 は今の時刻。終わっていない・中止していない回のうち、
// 話題のない回にだけ作る。大会の行を作る batch に足すので、作った回にも前からある回にも効く。
export const TOURNAMENT_TOPICS_SQL = `
  INSERT INTO board_topics (kind, game_id, tournament_id, created_at, listed_at, sort_at, live_posts, empty_until)
  SELECT 'tournament', game_id, id, ?1, starts_at, starts_at, 0, ends_at + 86400000
  FROM tournaments WHERE ends_at > ?1 AND cancelled_at IS NULL
  ON CONFLICT (tournament_id) WHERE tournament_id IS NOT NULL DO NOTHING`;

// ?1 は大会の内部 ID、?2 は順位を出す時刻（ADR 0208 決定 5）。
export const TOURNAMENT_STANDINGS_SQL = `
  WITH points AS (
    SELECT p.*, COALESCE(m.target_account_id, p.account_id) AS playerId
    FROM tournament_points p LEFT JOIN account_merges m ON m.source_account_id = p.account_id
    WHERE p.tournament_id = ?1
  )
  SELECT playerId, rank, units, knockouts,
    (EXISTS (SELECT 1 FROM deleted_accounts d WHERE d.account_id IN (points.account_id, points.playerId))
      OR EXISTS (
        -- 停止中の判定は realtime-api の activeSuspensionSql と同じ。統合で停止は統合先に写る。
        SELECT 1 FROM account_suspensions s WHERE s.account_id = points.playerId
          AND (s.ends_at IS NULL OR s.ends_at > ?2)
      )) AS excluded
  FROM points
`;

export const TOURNAMENT_POINTS_COUNT_SQL =
  "(SELECT COUNT(*) FROM tournament_points WHERE tournament_id = ?1)";

// ?5 は確定の batch で読んだ点の行数。指定時は直前の結果の INSERT も確かめる。
export const TOURNAMENT_RESULT_NOTIFICATIONS_SQL = `
INSERT INTO notifications (account_id, kind, created_at, tournament_id, rank, tied, units, games, entrants)
SELECT a.id, 'tournament', ?2, ?1, r.value ->> 'rank', r.value ->> 'tied',
  r.value ->> 'units', r.value ->> 'games', ?3
FROM json_each(?4) r JOIN accounts a ON a.id = r.value ->> 'accountId'
LEFT JOIN notification_state s ON s.account_id = a.id
WHERE COALESCE(s.tournaments, 1) = 1
  AND EXISTS (SELECT 1 FROM tournaments t WHERE t.id = ?1 AND t.finalized_at = ?2)
  AND (?5 IS NULL OR (changes() > 0 AND ${TOURNAMENT_POINTS_COUNT_SQL} = ?5))
ON CONFLICT (account_id, tournament_id) WHERE kind = 'tournament' DO NOTHING
`;
