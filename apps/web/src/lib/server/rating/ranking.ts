import { activeSuspensionSql } from "@tetraboard/realtime-api";
import {
  isPlacement,
  publicRating,
  skillPolicy,
  type RatingSystem,
} from "@tetraboard/rating/public";
import { playerProfile, type PlayerProfile } from "#lib/profile/players.ts";
import { profileRows, readPlayers } from "#lib/server/profile/players.ts";
import { ratingSystem } from "./reads.ts";
import type { RatedStanding } from "#lib/rating/standing.ts";

const hasIdentity = "EXISTS (SELECT 1 FROM account_identities i WHERE i.account_id = r.account_id)";

const notSuspended = `NOT EXISTS (
  SELECT 1 FROM account_suspensions s WHERE s.account_id = r.account_id
    AND ${activeSuspensionSql("s.ends_at", "?3")}
)`;

export type RankingEntry = {
  rank: number;
  rating: number;
  accountId: string;
  player: PlayerProfile;
};
export type Ranking = { top: RankingEntry[]; viewer: RankingEntry | { placement: number } | null };

type RankedRow = { source_id: string; id: string; rating: number };
type ViewerRow = RankedRow & { games: number; eligible: number };

function rankFromCount(result: D1Result) {
  const [count] = result.results as { above: number }[];
  return count!.above + 1;
}

/** 載せる人数。ゲームのページの入口は 1 位だけを読む（ADR 0122 の決定 4）。 */
export const rankingSize = 100;

export function rankingTopStatement(
  db: D1Database,
  gameId: string,
  limit = rankingSize,
  now = Date.now(),
): D1PreparedStatement {
  return profileRows(
    db,
    `
    SELECT r.account_id AS source_id, r.rating
    FROM ratings r
    WHERE r.game_id = ?1 AND r.games >= 5 AND ${hasIdentity} AND ${notSuspended}
    ORDER BY r.rating DESC, r.account_id
    LIMIT ?2
  `,
    "ORDER BY ids.rating DESC, ids.source_id",
  ).bind(ratingSystem(gameId) ? gameId : null, limit, now);
}

function rankingViewerStatement(
  db: D1Database,
  gameId: string,
  accountId: string,
  now: number,
): D1PreparedStatement {
  return profileRows(
    db,
    `
    SELECT r.account_id AS source_id, r.rating, r.games, ${hasIdentity} AS eligible
    FROM ratings r
    WHERE r.game_id = ?1 AND r.account_id = ?2 AND ${notSuspended}
  `,
  ).bind(gameId, accountId, now);
}

export function rankingAboveStatement(
  db: D1Database,
  gameId: string,
  accountId: string,
  system: RatingSystem,
  now = Date.now(),
  before: number | null = null,
): D1PreparedStatement {
  const { mu, publicBase, publicScale } = skillPolicy;
  const unrounded = (raw: string) =>
    system === "elo" ? raw : `(${publicBase} + ${publicScale} * (${raw} - ${mu}))`;
  const inverse =
    system === "elo" ? "cutoff" : `${mu} + (cutoff - ${publicBase}) / ${publicScale}.0`;
  // 負の値がちょうど半分のときも、Math.round と同じく大きい方の整数に丸める。
  // skill の逆算には丸め誤差がある。索引の境目を少し下げ、公開レートの換算式で確かめる。
  const lowerBound =
    system === "elo" ? "raw_cutoff" : "raw_cutoff - MAX(1.0, ABS(raw_cutoff)) * 1e-12";
  return db
    .prepare(`
    WITH viewer AS (
      SELECT COALESCE(?4, ${unrounded("r.rating")}) AS value
      FROM ratings r
      WHERE r.game_id = ?1 AND r.account_id = ?2 AND r.games >= 5 AND ${hasIdentity} AND ${notSuspended}
    ), parts AS (
      SELECT value, CAST(value AS INTEGER) AS whole FROM viewer
    ), boundary AS (
      SELECT whole + CASE
        WHEN value - whole >= 0.5 THEN 1
        WHEN value - whole < -0.5 THEN -1
        ELSE 0
      END + 0.5 AS cutoff FROM parts
    ), raw_boundary AS (
      SELECT cutoff, ${inverse} AS raw_cutoff FROM boundary
    )
    SELECT COUNT(*) AS above
    FROM raw_boundary b CROSS JOIN ratings r
    WHERE r.game_id = ?1 AND r.account_id <> ?2 AND r.games >= 5 AND r.rating >= ${lowerBound}
      AND ${unrounded("r.rating")} >= b.cutoff AND ${hasIdentity} AND ${notSuspended}
  `)
    .bind(gameId, accountId, now, before);
}

export async function readRatedStanding(
  db: D1Database,
  gameId: string,
  accountId: string,
  before: number | null,
  now = Date.now(),
): Promise<RatedStanding> {
  const system = ratingSystem(gameId);
  if (!system) return { games: 0, rank: null, beforeRank: null };
  const statements = [
    db
      .prepare(`
      SELECT r.games, (${hasIdentity} AND ${notSuspended}) AS eligible
      FROM ratings r WHERE r.game_id = ?1 AND r.account_id = ?2
    `)
      .bind(gameId, accountId, now),
    rankingAboveStatement(db, gameId, accountId, system, now),
  ];
  if (before !== null)
    statements.push(rankingAboveStatement(db, gameId, accountId, system, now, before));
  const [own, current, previous] = await db.batch(statements);
  const row = own?.results[0] as { games: number; eligible: number } | undefined;
  const games = row?.games ?? 0;
  if (!row?.eligible || isPlacement(games)) return { games, rank: null, beforeRank: null };
  return {
    games,
    rank: rankFromCount(current!),
    beforeRank: previous ? rankFromCount(previous) : null,
  };
}

/** `rankingStatements` と同じ順番の batch の結果から順位を組み立てる。 */
export function readRankingResults(gameId: string, results: readonly D1Result[]): Ranking {
  const [topResult, viewerResult, aboveResult] = results;
  if (!topResult) return { top: [], viewer: null };
  const system = ratingSystem(gameId);
  if (!system) return { top: [], viewer: null };
  const topRows = topResult.results as RankedRow[];
  const players = readPlayers(topRows);
  let rank = 0;
  let previous: number | undefined;
  const top = topRows.map((row, index) => {
    const rating = publicRating(system, row.rating);
    if (rating !== previous) rank = index + 1;
    previous = rating;
    return { rank, rating, accountId: row.id, player: playerProfile(row.source_id, players) };
  });

  const viewerRows = (viewerResult?.results ?? []) as ViewerRow[];
  const [row] = viewerRows;
  if (!row) return { top, viewer: null };
  if (isPlacement(row.games)) return { top, viewer: { placement: row.games } };
  if (!row.eligible) return { top, viewer: null };
  return {
    top,
    viewer: {
      rank: rankFromCount(aboveResult!),
      rating: publicRating(system, row.rating),
      accountId: row.id,
      player: playerProfile(row.source_id, readPlayers(viewerRows)),
    },
  };
}

/** 上位、本人、本人より上の人数を同じ batch で読む文。 */
export function rankingStatements(
  db: D1Database,
  gameId: string,
  viewerId: string | null,
  now = Date.now(),
): D1PreparedStatement[] {
  const system = ratingSystem(gameId);
  if (!system) return [];
  const statements = [rankingTopStatement(db, gameId, rankingSize, now)];
  if (viewerId !== null) {
    statements.push(
      rankingViewerStatement(db, gameId, viewerId, now),
      rankingAboveStatement(db, gameId, viewerId, system, now),
    );
  }
  return statements;
}

export async function readRanking(
  db: D1Database,
  gameId: string,
  viewerId: string | null,
  now = Date.now(),
): Promise<Ranking> {
  const statements = rankingStatements(db, gameId, viewerId, now);
  return readRankingResults(gameId, statements.length ? await db.batch(statements) : []);
}
