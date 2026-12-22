-- ランキングで認定を終えた人をレート順に読む（ADR 0122）。
CREATE INDEX ratings_certified ON ratings (game_id, rating DESC) WHERE games >= 5;

-- 0009 のランキング用の索引は ratings_certified に置き換える。読む文がなくなり、書くたびの更新だけが残るため（ADR 0122）。
DROP INDEX ratings_game_rating;

-- プレイヤーの大会優勝を数える（ADR 0122）。
CREATE INDEX legacy_tournament_results_account ON legacy_tournament_results (account_id, rank);
