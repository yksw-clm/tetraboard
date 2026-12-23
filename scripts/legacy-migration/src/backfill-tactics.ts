import { fourShogi, type FourShogiEvent } from "../../../packages/four-shogi/src/index.ts";
import type { BatchD1 } from "./d1.ts";
import { applyStatements, literal } from "./sql.ts";

export function backfillTactics(db: BatchD1, apply: boolean) {
  const counts = { matches: 0, seats: 0, skipped: 0 };
  let after = "";
  for (;;) {
    const rows = db.query<{ id: string; settings: string; events: string | null; missing: string }>(
      `SELECT m.id, m.settings, e.events,
         (SELECT json_group_array(p.seat) FROM match_players p
          WHERE p.match_id = m.id AND p.tactics IS NULL) AS missing
       FROM matches m
       LEFT JOIN match_events e ON e.match_id = m.id
       WHERE m.id > ? AND m.game_id = 'four-shogi'
         AND EXISTS (SELECT 1 FROM match_players p WHERE p.match_id = m.id AND p.tactics IS NULL)
         AND NOT EXISTS (SELECT 1 FROM match_players p WHERE p.match_id = m.id AND p.team IS NOT NULL)
       ORDER BY m.id LIMIT 10`,
      [after],
    );
    if (!rows.length) return counts;
    const updates = [];
    for (const row of rows) {
      counts.matches++;
      let masks: readonly number[] | null;
      try {
        const settings = fourShogi.parseSettings(JSON.parse(row.settings));
        const events = JSON.parse(row.events ?? "null") as FourShogiEvent[] | null;
        if (!settings || !Array.isArray(events) || events[0]?.type !== "started")
          throw new Error("棋譜が不正");
        masks = fourShogi.tactics!({ settings, events });
        if (masks === null) throw new Error("シングルスの設定が不正");
      } catch {
        counts.skipped++;
        continue;
      }
      const missing = JSON.parse(row.missing) as number[];
      for (const seat of missing) {
        const mask = masks[seat];
        if (mask === undefined) continue;
        const location = { file: "backfill-tactics", line: counts.matches };
        updates.push({
          ...location,
          name: location.file,
          sql: `UPDATE match_players SET tactics = ${mask} WHERE match_id = ${literal(row.id, location)} AND seat = ${seat} AND tactics IS NULL`,
        });
        counts.seats++;
      }
    }
    if (apply) applyStatements(db, updates, "replay-safe");
    after = rows.at(-1)!.id;
  }
}
