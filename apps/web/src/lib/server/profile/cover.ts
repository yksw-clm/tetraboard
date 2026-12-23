import { imagesVisible } from "#lib/server/images/switch.ts";
import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";

export function readCover(db: D1Database, accountId: string, now: number): Promise<string | null> {
  return db
    .prepare(`
      WITH owner AS (
        SELECT COALESCE(
          (SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1
        ) AS id
      )
      SELECT image.id
      FROM owner
      JOIN profiles p ON p.account_id = owner.id
      JOIN cover_images image ON image.id = p.cover_image AND image.account_id = owner.id
      WHERE image.state = 'active' AND ${imagesVisible}
        AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id IN (?1, owner.id))
        AND ${premiumUntilSql("owner.id")} > ?2
    `)
    .bind(accountId, now)
    .first<string>("id");
}

export async function hasSelectedCover(db: D1Database, accountId: string): Promise<boolean> {
  const id = await db
    .prepare(`
      SELECT cover_image FROM profiles
      WHERE account_id = COALESCE(
        (SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1
      )
    `)
    .bind(accountId)
    .first<string>("cover_image");
  return id !== null;
}
