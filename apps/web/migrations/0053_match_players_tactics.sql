-- 戦法の判定は棋譜の再生が必要なので SQL では埋めない。
-- 既存局は bun run legacy-migration backfill-tactics --apply --local で埋める（ADR 0188）。
ALTER TABLE match_players ADD COLUMN tactics INTEGER CHECK (tactics >= 0);
