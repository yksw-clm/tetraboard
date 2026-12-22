import { lobbyGame } from "#lib/lobby/catalog.ts";

export function favoritesStatement(db: D1Database, accountId: string): D1PreparedStatement {
  return db
    .prepare("SELECT game_id FROM account_favorite_games WHERE account_id = ?")
    .bind(accountId);
}

export function readFavorites(rows: readonly unknown[]) {
  return (rows as readonly { game_id: string }[])
    .map(({ game_id }) => game_id)
    .filter((id) => lobbyGame(id));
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
