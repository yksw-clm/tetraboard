-- ランキングで認定を終えた人をレート順に読む（ADR 0122）。
CREATE INDEX ratings_certified ON ratings (game_id, rating DESC) WHERE games >= 5;

-- プレイヤーの大会優勝を数える（ADR 0122）。
CREATE INDEX legacy_tournament_results_account ON legacy_tournament_results (account_id, rank);
