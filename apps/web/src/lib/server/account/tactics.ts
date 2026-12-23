import { tactics } from "@tetraboard/four-shogi/tactics-table";
import { total, type TacticRecord } from "#lib/tactics/data.ts";
import { countedMatch, drawnMatch, ownSeats } from "./own-matches.ts";

export async function readTactics(db: D1Database, accountId: string): Promise<TacticRecord[]> {
  const { results } = await db
    .prepare(
      `WITH own AS (${ownSeats("ended_at IS NOT NULL")})
       SELECT CASE WHEN ${drawnMatch("p")} THEN 0 ELSE p.rank END AS rank, ${tactics.map((_, bit) => `SUM((p.tactics >> ${bit}) & 1) AS bit${bit}`).join(", ")}
       FROM own
       JOIN matches m ON m.id = own.match_id
       JOIN match_players p ON p.match_id = m.id AND p.seat = own.own_seat
       WHERE m.game_id = 'four-shogi' AND p.tactics IS NOT NULL AND p.rank IN (1, 2, 3, 4)
         AND p.team IS NULL AND ${countedMatch("m")}
       GROUP BY 1`,
    )
    .bind(accountId)
    .all<Record<string, number>>();
  return tactics
    .map(({ id }, bit): TacticRecord => {
      const ranks: TacticRecord["ranks"] = [0, 0, 0, 0];
      let draws = 0;
      for (const row of results) {
        if (row.rank === 0) draws = row[`bit${bit}`]!;
        else ranks[row.rank! - 1] = row[`bit${bit}`]!;
      }
      return { id, ranks, draws };
    })
    .filter((record) => total(record) > 0);
}
