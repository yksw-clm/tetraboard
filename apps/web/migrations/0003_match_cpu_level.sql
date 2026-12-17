ALTER TABLE match_players ADD COLUMN cpu_level TEXT
  CHECK ((kind = 'cpu') = (cpu_level IS NOT NULL));
