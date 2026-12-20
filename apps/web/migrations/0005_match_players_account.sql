ALTER TABLE match_players ADD COLUMN ended_at INTEGER;

UPDATE match_players
SET ended_at = (SELECT ended_at FROM matches WHERE matches.id = match_players.match_id);

CREATE INDEX match_players_account_ended ON match_players(account_id, ended_at);
