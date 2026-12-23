import { imagesVisible } from "#lib/server/images/switch.ts";
import { premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import { readProfileMessage } from "#lib/profile/details.ts";
import { profileRows, readPlayers, type LoadedRow } from "./players.ts";

function coverStatement(db: D1Database, ids: readonly string[], now: number) {
  return db
    .prepare(`
      WITH owner AS (
        SELECT value AS source_id, COALESCE(
          (SELECT target_account_id FROM account_merges WHERE source_account_id = value), value
        ) AS id FROM json_each(?1)
      )
      SELECT owner.source_id, image.id
      FROM owner
      JOIN profiles p ON p.account_id = owner.id
      JOIN cover_images image ON image.id = p.cover_image AND image.account_id = owner.id
      WHERE image.state = 'active' AND ${imagesVisible}
        AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id IN (owner.source_id, owner.id))
        AND ${premiumUntilSql("owner.id")} > ?2
    `)
    .bind(JSON.stringify(ids), now);
}

export function readCover(db: D1Database, accountId: string, now: number): Promise<string | null> {
  return coverStatement(db, [accountId], now).first<string>("id");
}

export async function loadPlayersWithCovers(db: D1Database, ids: readonly string[]) {
  if (ids.length === 0) return readPlayers([]);
  const now = Date.now();
  const [players, covers] = await db.batch([
    profileRows(db, "SELECT DISTINCT value AS source_id FROM json_each(?)").bind(
      JSON.stringify(ids),
    ),
    coverStatement(db, ids, now),
  ]);
  const profiles = readPlayers(players!.results, now);
  for (const row of players!.results as LoadedRow[]) {
    if (!row.member || row.deleted) continue;
    const profile = profiles.get(row.source_id);
    const message = readProfileMessage(row.message);
    if (profile && message !== null) profile.message = message;
  }
  const results = covers!.results as { source_id: string; id: string }[];
  for (const { source_id, id } of results) {
    const profile = profiles.get(source_id);
    if (profile) profile.coverImage = id;
  }
  return profiles;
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
