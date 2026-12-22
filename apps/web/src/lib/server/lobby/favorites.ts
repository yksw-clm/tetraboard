import { lobbyGame } from "#lib/lobby/catalog.ts";

export async function readFavorites(db: D1Database, accountId: string) {
  const { results } = await db
    .prepare("SELECT game_id FROM account_favorite_games WHERE account_id = ?")
    .bind(accountId)
    .all<{ game_id: string }>();
  return results.map(({ game_id }) => game_id).filter((id) => lobbyGame(id));
}

export async function addFavorite(db: D1Database, accountId: string, gameId: string) {
  await db
    .prepare(`
      INSERT INTO account_favorite_games (account_id, game_id, created_at)
      VALUES (?, ?, ?) ON CONFLICT(account_id, game_id) DO NOTHING
    `)
    .bind(accountId, gameId, Date.now())
    .run();
}

export async function removeFavorite(db: D1Database, accountId: string, gameId: string) {
  await db
    .prepare("DELETE FROM account_favorite_games WHERE account_id = ? AND game_id = ?")
    .bind(accountId, gameId)
    .run();
}
