ALTER TABLE profiles ADD COLUMN message TEXT;
ALTER TABLE profiles ADD COLUMN favorite_games TEXT CHECK (favorite_games IS NULL OR json_valid(favorite_games));
