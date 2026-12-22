-- 棋譜は 1 局数 KB〜数十 KB あるので、入れ子のオブジェクトがない最初の出来事だけを読む。
-- 古いコードの INSERT も通るように NULL を許す。切り替えまでに保存した局は空のまま、
-- 先手と後手の数から外す。
ALTER TABLE match_players ADD COLUMN turn_order INTEGER CHECK (turn_order BETWEEN 1 AND 4);

WITH first_events AS (
  SELECT match_id, substr(events, 2, instr(events, '}') - 1) AS event
  FROM match_events
  WHERE substr(events, 1, 1) = '['
), valid_events AS (
  SELECT match_id, CASE WHEN json_valid(event) THEN event END AS event
  FROM first_events
), assignments AS (
  SELECT m.id, m.game_id, json_extract(e.event, '$.black') AS black,
    json_type(e.event, '$.black') AS black_type,
    CASE
      WHEN m.game_id IN ('shogi', 'four-shogi') THEN e.event -> '$.sides'
      ELSE e.event -> '$.colors'
    END AS assignment
  FROM matches m
  JOIN valid_events e ON e.match_id = m.id
  WHERE json_extract(e.event, '$.type') = 'started'
), valid_assignments AS (
  SELECT * FROM assignments
  WHERE CASE
    WHEN game_id IN ('reversi', 'gomoku') THEN black_type = 'integer' AND black IN (0, 1)
    WHEN json_type(assignment) = 'array' THEN (
      SELECT COUNT(*) = CASE WHEN game_id = 'shogi' THEN 2 ELSE 4 END
        AND COUNT(DISTINCT value) = COUNT(*)
        AND MIN(CASE
          WHEN game_id = 'shogi' THEN value IN ('south', 'north')
          WHEN game_id = 'four-shogi' THEN value IN ('south', 'west', 'north', 'east')
          WHEN game_id IN ('four-reversi', 'four-gomoku') THEN value IN ('black', 'white', 'red', 'blue')
          ELSE 0
        END IS TRUE)
      FROM json_each(assignment)
    )
    ELSE 0
  END
), orders AS (
  SELECT p.match_id, p.seat, CASE a.game_id
    WHEN 'reversi' THEN CASE WHEN p.seat = a.black THEN 1 ELSE 2 END
    WHEN 'gomoku' THEN CASE WHEN p.seat = a.black THEN 1 ELSE 2 END
    WHEN 'shogi' THEN CASE json_extract(a.assignment, '$[' || p.seat || ']')
      WHEN 'south' THEN 1 WHEN 'north' THEN 2 END
    WHEN 'four-shogi' THEN CASE json_extract(a.assignment, '$[' || p.seat || ']')
      WHEN 'south' THEN 1 WHEN 'west' THEN 2 WHEN 'north' THEN 3 WHEN 'east' THEN 4 END
    ELSE CASE json_extract(a.assignment, '$[' || p.seat || ']')
      WHEN 'black' THEN 1 WHEN 'white' THEN 2 WHEN 'red' THEN 3 WHEN 'blue' THEN 4 END
    END AS turn_order
  FROM match_players p
  JOIN valid_assignments a ON a.id = p.match_id
  WHERE p.seat BETWEEN 0 AND CASE WHEN a.game_id LIKE 'four-%' THEN 3 ELSE 1 END
)
UPDATE match_players AS p
SET turn_order = orders.turn_order
FROM orders
WHERE p.match_id = orders.match_id AND p.seat = orders.seat
  AND p.turn_order IS NULL AND orders.turn_order IS NOT NULL;
