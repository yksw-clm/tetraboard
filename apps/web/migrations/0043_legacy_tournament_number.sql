-- NULL はこの migration より前に入れたリハーサルの行だけに許す。移行の道具は必ず番号を入れる。
ALTER TABLE legacy_tournaments ADD COLUMN number INTEGER CHECK (number >= 1);

CREATE UNIQUE INDEX legacy_tournaments_number ON legacy_tournaments (number);
