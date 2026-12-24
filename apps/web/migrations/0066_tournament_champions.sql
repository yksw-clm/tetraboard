-- そのゲームでいちばん新しく確定した大会を引く（ADR 0215）。大会が増えても 1 行だけ読む。
CREATE INDEX tournaments_game_finalized ON tournaments (game_id, finalized_at)
  WHERE finalized_at IS NOT NULL;
CREATE INDEX legacy_tournaments_game_finalized ON legacy_tournaments (game_id, finalized_at);
