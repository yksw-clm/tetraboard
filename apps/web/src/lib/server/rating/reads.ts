import { publicRating } from "@tetraboard/rating/public";
import { ratedGames, ratingSystem } from "#lib/rating/open-games.ts";

export { ratingSystem };

const ratedGameIds = () => ratedGames().map(({ id }) => id);

type RatingRow = { game_id: string; rating: number; games: number };

export function ownRatingsStatement(
  db: D1Database,
  accountId: string,
  { membersOnly = false }: { membersOnly?: boolean } = {},
): D1PreparedStatement {
  // ロビーでは親のプロフィールを待たず、ログイン手段があるときだけ ratings の索引を引く。
  const owner = membersOnly
    ? "(SELECT ?1 WHERE EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1))"
    : "?1";
  return db
    .prepare(`
      SELECT game_id, rating, games FROM ratings
      WHERE account_id = ${owner} AND game_id IN (SELECT value FROM json_each(?2))
      ORDER BY game_id
    `)
    .bind(accountId, JSON.stringify(ratedGameIds()));
}

export function readOwnRatings(rows: readonly unknown[]) {
  return (rows as readonly RatingRow[]).map(({ game_id: gameId, rating, games }) => ({
    gameId,
    rating: publicRating(ratingSystem(gameId)!, rating),
    games,
  }));
}

export function ratingTrendStatement(db: D1Database, accountId: string): D1PreparedStatement {
  const games = ratedGameIds();
  if (games.length === 0)
    return db.prepare("SELECT NULL AS game_id, NULL AS rating, NULL AS games WHERE 0");

  // ゲームごとに索引の末尾から 30 局だけ読み、返すときに局数の古い順に並べる。
  const recent = games.map(
    (_, index) => `
    SELECT * FROM (
      SELECT game_id, rating_after AS rating, games FROM rating_changes
      WHERE account_id = ?1 AND game_id = ?${index + 2}
      ORDER BY games DESC LIMIT 30
    )
  `,
  );
  return db
    .prepare(`${recent.join(" UNION ALL ")} ORDER BY game_id, games`)
    .bind(accountId, ...games);
}

export function readRatingTrend(rows: readonly unknown[]) {
  return readOwnRatings(rows);
}

export function tournamentWinsStatement(db: D1Database, accountId: string): D1PreparedStatement {
  // 新版の確定した大会と旧版の大会の 1 位を足す。統合元の行も本人として数え、
  // 同じ大会に統合元と統合先の両方の 1 位があれば 1 回にする（ADR 0122、0172 の決定 10・11）。
  const owners = `
    SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
  `;
  return db
    .prepare(`
      SELECT game_id, COUNT(*) AS wins FROM (
        SELECT 'new' AS origin, t.game_id, r.tournament_id
        FROM tournament_results r
        JOIN tournaments t ON t.id = r.tournament_id
        WHERE r.account_id IN (${owners}) AND r.rank = 1
        UNION
        SELECT 'legacy', t.game_id, r.tournament_id
        FROM legacy_tournament_results r
        JOIN legacy_tournaments t ON t.id = r.tournament_id
        WHERE r.account_id IN (${owners}) AND r.rank = 1
      )
      GROUP BY game_id
      ORDER BY game_id
    `)
    .bind(accountId);
}

export function readTournamentWins(rows: readonly unknown[]) {
  return (rows as readonly { game_id: string; wins: number }[]).map(({ game_id, wins }) => ({
    gameId: game_id,
    wins,
  }));
}
