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

/** 公開プレイヤーページと同じ内部 ID の解決を行い、認定中も含めて読む。 */
export async function readPublicPlayerRating(
  db: D1Database,
  gameId: string,
  accountId: string,
  now: number,
) {
  const system = ratingSystem(gameId);
  if (system === null) return null;
  const row = await db
    .prepare(`
      SELECT r.rating, r.games
      FROM ratings r
      WHERE r.game_id = ?1 AND r.account_id = COALESCE(
        (SELECT target_account_id FROM account_merges WHERE source_account_id = ?2), ?2
      )
        AND ${hasIdentity} AND ${notSuspended}
        AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id IN (?2, r.account_id))
        AND NOT EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id IN (?2, r.account_id))
    `)
    .bind(gameId, accountId, now)
    .first<{ rating: number; games: number }>();
  return row ? { rating: publicRating(system, row.rating), games: row.games } : null;
}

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

function ratingComparison(system: RatingSystem) {
  const { mu, publicBase, publicScale } = skillPolicy;
  const unrounded = (raw: string) =>
    system === "elo" ? raw : `(${publicBase} + ${publicScale} * (${raw} - ${mu}))`;
  const inverse =
    system === "elo" ? "cutoff" : `${mu} + (cutoff - ${publicBase}) / ${publicScale}.0`;
  // 負の値がちょうど半分のときも、Math.round と同じく大きい方の整数に丸める。
  // skill の逆算には丸め誤差がある。索引の境目を少し下げ、公開レートの換算式で確かめる。
  const lowerBound =
    system === "elo" ? "raw_cutoff" : "raw_cutoff - MAX(1.0, ABS(raw_cutoff)) * 1e-12";
  const boundary = `
    parts AS (
      SELECT *, CAST(value AS INTEGER) AS whole FROM viewer
    ), boundary AS (
      SELECT *, whole + CASE
        WHEN value - whole >= 0.5 THEN 1
        WHEN value - whole < -0.5 THEN -1
        ELSE 0
      END + 0.5 AS cutoff FROM parts
    ), raw_boundary AS (
      SELECT *, ${inverse} AS raw_cutoff FROM boundary
    )
  `;
  const above = `r.game_id = ?1 AND r.games >= 5 AND r.rating >= ${lowerBound}
    AND ${unrounded("r.rating")} >= b.cutoff AND ${hasIdentity} AND ${notSuspended}`;
  return { unrounded, boundary, above };
}

export function rankingAboveStatement(
  db: D1Database,
  gameId: string,
  accountId: string,
  system: RatingSystem,
  now = Date.now(),
): D1PreparedStatement {
  const { unrounded, boundary, above } = ratingComparison(system);
  return db
    .prepare(`
    WITH viewer AS (
      SELECT ${unrounded("r.rating")} AS value
      FROM ratings r
      WHERE r.game_id = ?1 AND r.account_id = ?2 AND r.games >= 5 AND ${hasIdentity} AND ${notSuspended}
    ), ${boundary}
    SELECT COUNT(*) AS above
    FROM raw_boundary b CROSS JOIN ratings r
    WHERE ${above}
  `)
    .bind(gameId, accountId, now);
}

export async function readRatedStanding(
  db: D1Database,
  gameId: string,
  accountId: string,
  games: number,
  now = Date.now(),
): Promise<RatedStanding> {
  const system = ratingSystem(gameId);
  if (!system) return { saved: false };
  const { unrounded, boundary, above } = ratingComparison(system);
  const [result] = await db.batch<{ rank: number | null; beforeRank: number | null }>([
    db
      .prepare(`
      WITH own AS (
        SELECT match_id, rating_before, rating_after, games
        FROM rating_changes
        WHERE account_id = ?2 AND game_id = ?1 AND games = ?4
      ), eligible AS (
        SELECT own.* FROM own
        JOIN ratings r ON r.game_id = ?1 AND r.account_id = ?2
        WHERE own.games >= 5 AND ${hasIdentity} AND ${notSuspended}
      ), viewer AS (
        SELECT match_id, 0 AS previous, ${unrounded("rating_after")} AS value FROM eligible
        UNION ALL
        SELECT match_id, 1, ${unrounded("rating_before")} FROM eligible WHERE games > 5
      ), ${boundary}, standings AS (
        SELECT b.previous, 1 + (
          SELECT COUNT(*) FROM ratings r
          WHERE ${above} AND r.account_id <> ?2
            AND (b.previous = 0 OR NOT EXISTS (
              SELECT 1 FROM rating_changes c
              WHERE c.match_id = b.match_id AND c.account_id = r.account_id
            ))
        ) + CASE WHEN b.previous = 1 THEN (
          SELECT COUNT(*) FROM rating_changes c
          JOIN ratings r ON r.account_id = c.account_id AND r.game_id = ?1
          WHERE c.match_id = b.match_id AND c.account_id <> ?2 AND c.games > 5
            AND ${unrounded("c.rating_before")} >= b.cutoff AND ${hasIdentity} AND ${notSuspended}
        ) ELSE 0 END AS rank
        FROM raw_boundary b
      )
      SELECT
        (SELECT rank FROM standings WHERE previous = 0) AS rank,
        (SELECT rank FROM standings WHERE previous = 1) AS beforeRank
      FROM own
    `)
      .bind(gameId, accountId, now, games),
  ]);
  const row = result?.results[0];
  return row ? { saved: true, ...row } : { saved: false };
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
