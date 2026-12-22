-- 管理画面の「数字」が、終局の時刻の範囲で人間の席を読む（ADR 0116）。
CREATE INDEX match_players_ended ON match_players(ended_at);
