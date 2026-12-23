import { playerProfile } from "#lib/profile/players.ts";
import type { CountKind } from "#lib/rating/count-ranking.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import { hasIdentity, notSuspended, rankingSize } from "./ranking.ts";

type CountRow = { source_id: string; id: string; value: number | null };
type AboveRow = { above: number; nextValue: number | null; nextRank: number };
const eligible = `${hasIdentity} AND ${notSuspended}`;

export function countRankingTopStatement(
  db: D1Database,
  gameId: string,
  period: string,
  kind: CountKind,
  limit = rankingSize,
  now = Date.now(),
) {
  return profileRows(
    db,
    `
    SELECT r.account_id AS source_id, r.${kind} AS value, r.${kind}_at AS reached_at
    FROM match_tallies r
    WHERE r.game_id = ?1 AND r.period = ?2 AND r.${kind} > 0 AND ${eligible}
    ORDER BY r.${kind} DESC, r.${kind}_at, r.account_id
    LIMIT ?4
  `,
    "ORDER BY ids.value DESC, ids.reached_at, ids.source_id",
  ).bind(gameId, period, now, limit);
}

export function readCountTop(result: D1Result, now = Date.now()) {
  const rows = result.results as (CountRow & { value: number })[];
  const players = readPlayers(rows, now);
  let rank = 0;
  let previous: number | undefined;
  return rows.map((row, index) => {
    if (row.value !== previous) rank = index + 1;
    previous = row.value;
    return {
      rank,
      value: row.value,
      accountId: row.id,
      player: playerProfile(row.source_id, players),
    };
  });
}

export function countRankingStatements(
  db: D1Database,
  gameId: string,
  period: string,
  kind: CountKind,
  viewerId: string | null,
  now: number,
) {
  const top = countRankingTopStatement(db, gameId, period, kind, rankingSize, now);
  if (viewerId === null) return [top];
  const viewer = profileRows(
    db,
    `
    SELECT r.id AS source_id, t.${kind} AS value
    FROM (SELECT id, id AS account_id FROM accounts WHERE id = ?4) r
    LEFT JOIN match_tallies t ON t.account_id = r.id AND t.game_id = ?1 AND t.period = ?2
    WHERE ${eligible}
  `,
  ).bind(gameId, period, now, viewerId);
  const above = db
    .prepare(`
    WITH viewer AS (
      SELECT r.${kind} AS value FROM match_tallies r
      WHERE r.game_id = ?1 AND r.period = ?2 AND r.account_id = ?4 AND r.${kind} > 0 AND ${eligible}
    ), higher AS MATERIALIZED (
      SELECT r.${kind} AS value
      FROM viewer v CROSS JOIN match_tallies r
      WHERE r.game_id = ?1 AND r.period = ?2 AND r.${kind} > 0 AND r.${kind} > v.value AND ${eligible}
    ), next AS (
      SELECT COUNT(*) AS above, MIN(value) AS nextValue FROM higher
    )
    SELECT above, nextValue, above - (SELECT COUNT(*) FROM higher WHERE value = nextValue) + 1 AS nextRank
    FROM next
  `)
    .bind(gameId, period, now, viewerId);
  return [top, viewer, above];
}

export async function readCountRanking(
  db: D1Database,
  gameId: string,
  period: string,
  kind: CountKind,
  viewerId: string | null,
  now = Date.now(),
) {
  const [topResult, viewerResult, aboveResult] = await db.batch(
    countRankingStatements(db, gameId, period, kind, viewerId, now),
  );
  const top = readCountTop(topResult!, now);
  const rows = (viewerResult?.results ?? []) as CountRow[];
  const row = rows[0];
  if (!row) return { top, viewer: null };
  const above = aboveResult!.results[0] as AboveRow;
  const value = row.value ?? 0;
  return {
    top,
    viewer: {
      accountId: row.id,
      player: playerProfile(row.source_id, readPlayers(rows, now)),
      value,
      rank: value > 0 ? above.above + 1 : null,
      next:
        above.nextValue === null ? null : { gap: above.nextValue - value, rank: above.nextRank },
    },
  };
}
