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
