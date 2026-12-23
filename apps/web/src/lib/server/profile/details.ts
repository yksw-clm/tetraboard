import {
  readFavoriteGames,
  readProfileMessage,
  type ProfileDetails,
} from "#lib/profile/details.ts";

export async function readProfileDetails(
  db: D1Database,
  accountId: string,
): Promise<ProfileDetails> {
  const row = await db
    .prepare(`
    WITH owner AS (
      SELECT COALESCE(
        (SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1
      ) AS id
    )
    SELECT p.message, p.favorite_games
    FROM owner JOIN profiles p ON p.account_id = owner.id
    WHERE EXISTS (SELECT 1 FROM account_identities WHERE account_id = owner.id)
  `)
    .bind(accountId)
    .first<{ message: string | null; favorite_games: string | null }>();
  return {
    message: readProfileMessage(row?.message),
    favoriteGames: readFavoriteGames(row?.favorite_games),
  };
}
