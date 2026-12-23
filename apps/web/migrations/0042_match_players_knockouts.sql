-- 四人将棋のシングルスは、棋譜の着手から席ごとの撃破数を埋める。
-- 古いコードの INSERT も通るように NULL を許す。空の局は撃破率の分母から外す。
ALTER TABLE match_players ADD COLUMN knockouts INTEGER CHECK (knockouts BETWEEN 0 AND 3);

WITH singles_events AS (
  SELECT m.id, CASE WHEN json_valid(e.events) THEN e.events END AS events
  FROM matches m
  JOIN match_events e ON e.match_id = m.id
  WHERE m.game_id = 'four-shogi'
    AND NOT EXISTS (
      SELECT 1 FROM match_players p WHERE p.match_id = m.id AND p.team IS NOT NULL
    )
), valid_matches AS (
  SELECT id, events
  FROM singles_events
  WHERE json_type(events) = 'array'
    AND EXISTS (
      SELECT 1 FROM json_each(events) AS event
      WHERE event.type = 'object' AND event.value ->> '$.type' = 'started'
    )
), knockouts_by_seat AS (
  SELECT m.id, event.value ->> '$.seat' AS seat, COUNT(*) AS knockouts
  FROM valid_matches m, json_each(m.events) AS event,
    json_each(CASE WHEN event.type = 'object' THEN event.value -> '$.eliminated' END) AS eliminated
  WHERE event.type = 'object' AND event.value ->> '$.type' = 'played'
    AND eliminated.type = 'object' AND eliminated.value ->> '$.reason' = 'checkmate'
    AND eliminated.value ->> '$.seat' <> event.value ->> '$.seat'
  GROUP BY m.id, event.value ->> '$.seat'
)
UPDATE match_players AS p
SET knockouts = COALESCE((
  SELECT k.knockouts FROM knockouts_by_seat k WHERE k.id = m.id AND k.seat = p.seat
), 0)
FROM valid_matches m
WHERE p.match_id = m.id AND p.knockouts IS NULL;
