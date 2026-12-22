import { isRatedOpen, publicRating, type RatingSystem } from "@tetraboard/rating/public";
import { lobbyGame, lobbyGames } from "#lib/lobby/catalog.ts";

/**
 * レートを出すゲームの方式。レート戦を開いていないか、方式のないゲームなら null。
 * 方式はゲームの定義の `rating` と同じ値を catalog に持つ（ADR 0122 の決定 1）。
 */
export function ratingSystem(gameId: string): RatingSystem | null {
  const rating = lobbyGame(gameId)?.rating;
  return rating && rating !== "none" && isRatedOpen(gameId) ? rating : null;
}

const ratedGameIds = () => lobbyGames.map(({ id }) => id).filter((id) => ratingSystem(id));

type RatingRow = { game_id: string; rating: number; games: number };

export function ownRatingsStatement(db: D1Database, accountId: string): D1PreparedStatement {
  return db
    .prepare(`
      SELECT game_id, rating, games FROM ratings
      WHERE account_id = ? AND game_id IN (SELECT value FROM json_each(?))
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
  return db
    .prepare(`
      SELECT t.game_id, COUNT(*) AS wins
      FROM legacy_tournament_results r
      JOIN legacy_tournaments t ON t.id = r.tournament_id
      WHERE r.account_id = ? AND r.rank = 1
      GROUP BY t.game_id
      ORDER BY t.game_id
    `)
    .bind(accountId);
}

export function readTournamentWins(rows: readonly unknown[]) {
  return (rows as readonly { game_id: string; wins: number }[]).map(({ game_id, wins }) => ({
    gameId: game_id,
    wins,
  }));
}
