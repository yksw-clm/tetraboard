-- 対局の種類（ADR 0195 決定 1）。rated → tournament → cpu → human の順に決める。
ALTER TABLE matches ADD COLUMN kind TEXT NOT NULL DEFAULT 'human'
  CHECK (kind IN ('rated', 'tournament', 'human', 'cpu'));
-- 再生の最後の手数（?step= の最大）。数えられない局は NULL。
ALTER TABLE matches ADD COLUMN moves INTEGER CHECK (moves >= 0);
ALTER TABLE match_players ADD COLUMN game_id TEXT;
ALTER TABLE match_players ADD COLUMN match_kind TEXT
  CHECK (match_kind IN ('rated', 'tournament', 'human', 'cpu'));

UPDATE matches SET kind = CASE WHEN rated = 1 THEN 'rated'
    WHEN tournament_id IS NOT NULL THEN 'tournament'
    WHEN EXISTS (SELECT 1 FROM match_players WHERE match_id = matches.id AND kind = 'cpu') THEN 'cpu'
    ELSE 'human' END;
UPDATE match_players SET (game_id, match_kind) = (
  SELECT game_id, kind FROM matches WHERE id = match_players.match_id
);

CREATE TRIGGER matches_kind_after_insert AFTER INSERT ON matches BEGIN
  UPDATE matches SET kind = CASE WHEN rated = 1 THEN 'rated'
    WHEN tournament_id IS NOT NULL THEN 'tournament'
    WHEN EXISTS (SELECT 1 FROM match_players WHERE match_id = matches.id AND kind = 'cpu') THEN 'cpu'
    ELSE 'human' END WHERE id = NEW.id;
END;

CREATE TRIGGER matches_kind_after_update AFTER UPDATE OF rated, tournament_id ON matches BEGIN
  UPDATE matches SET kind = CASE WHEN rated = 1 THEN 'rated'
    WHEN tournament_id IS NOT NULL THEN 'tournament'
    WHEN EXISTS (SELECT 1 FROM match_players WHERE match_id = matches.id AND kind = 'cpu') THEN 'cpu'
    ELSE 'human' END WHERE id = NEW.id;
END;

CREATE TRIGGER match_players_kind_after_match_update AFTER UPDATE OF kind ON matches BEGIN
  UPDATE match_players SET match_kind = NEW.kind WHERE match_id = NEW.id;
END;

CREATE TRIGGER match_players_kind_after_insert AFTER INSERT ON match_players BEGIN
  UPDATE matches SET kind = 'cpu' WHERE id = NEW.match_id AND NEW.kind = 'cpu' AND kind = 'human';
  UPDATE match_players SET (game_id, match_kind) = (
    SELECT game_id, kind FROM matches WHERE id = NEW.match_id
  ) WHERE rowid = NEW.rowid;
END;

CREATE INDEX match_players_account_game_kind
  ON match_players(account_id, game_id, match_kind, ended_at, match_id) WHERE ended_at IS NOT NULL;
CREATE INDEX matches_game_kind_ended
  ON matches(game_id, kind, ended_at, id) WHERE kind <> 'cpu';
