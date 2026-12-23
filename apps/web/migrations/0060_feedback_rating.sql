ALTER TABLE feedback ADD COLUMN rating INTEGER CHECK (rating BETWEEN 1 AND 5);
ALTER TABLE feedback ADD COLUMN game_id TEXT;
ALTER TABLE feedback ADD COLUMN match_kind TEXT;
ALTER TABLE feedback ADD COLUMN with_cpu INTEGER CHECK (with_cpu IN (0, 1));

CREATE INDEX feedback_rating ON feedback (kind, rating, created_at);
