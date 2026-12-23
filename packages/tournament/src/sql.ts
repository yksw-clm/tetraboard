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
