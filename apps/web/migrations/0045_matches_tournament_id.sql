-- 大会の対局に、大会の内部 ID を持つ（ADR 0172 決定 4、ADR 0179 決定 6）。ふつうの対局は NULL。
-- 「前回の続きから」で大会の対局を除くために、点の記録（5b）より先に足す。古いコードの INSERT も通るように NULL を許す。
ALTER TABLE matches ADD COLUMN tournament_id TEXT;
