import { isPremium, premiumUntilSql } from "#lib/server/premium/entitlement.ts";
import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import { readFavoriteGames, readProfileMessage } from "#lib/profile/details.ts";
import { ownProfile, type ProfileRow } from "./players.ts";

export async function findPublicPlayer(
  db: D1Database,
  id: string,
  byHandle = false,
  now = Date.now(),
) {
  const row = await db
    .prepare(
      `
      WITH requested AS (
        SELECT ${
          byHandle
            ? `COALESCE(
          (SELECT account_id FROM profiles WHERE handle = ?1),
          (SELECT account_id FROM handle_history WHERE handle = ?1)
        )`
            : "?1"
        } AS id
      )
      SELECT a.id, p.display_name, image.id AS avatar_image, p.avatar_preset, p.handle, p.message, p.favorite_games,
        ${premiumUntilSql("COALESCE(m.target_account_id, r.id)")} AS premium_until,
        d.account_id IS NOT NULL OR target_deleted.account_id IS NOT NULL AS deleted,
        EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) AS member
      FROM requested r
      LEFT JOIN account_merges m ON m.source_account_id = r.id
      LEFT JOIN accounts a ON a.id = COALESCE(m.target_account_id, r.id)
      LEFT JOIN profiles p ON p.account_id = a.id
      ${activeAvatarJoin()}
      LEFT JOIN deleted_accounts d ON d.account_id = r.id
      LEFT JOIN deleted_accounts target_deleted ON target_deleted.account_id = m.target_account_id
      WHERE NOT EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id IN (r.id, a.id))
    `,
    )
    .bind(id)
    .first<
      ProfileRow & {
        id: string | null;
        member: number;
        message: string | null;
        favorite_games: string | null;
      }
    >();
  if (row?.deleted) return { kind: "deleted" } as const;
  if (!row?.id) return { kind: "unknown" } as const;
  const member = Boolean(row.member);
  const { name, avatar, handle } = ownProfile(row.id, member, row);
  const segment = handle ? `@${handle}` : encodeURIComponent(row.id);
  return {
    kind: "player",
    id: row.id,
    name,
    avatar,
    handle,
    guest: !member,
    message: member ? readProfileMessage(row.message) : null,
    favoriteGames: member ? readFavoriteGames(row.favorite_games) : [],
    ...(isPremium(row.premium_until ?? null, now) ? { premium: true as const } : {}),
    segment,
  } as const;
}

export async function resolvePublicPlayer(db: D1Database, id: string, pathname: string) {
  const explicitHandle = id.startsWith("@");
  const input = explicitHandle ? id.slice(1) : id;
  const handle = /^[a-z0-9_]{3,20}$/i.test(input);
  if (explicitHandle && !handle) return { kind: "unknown" } as const;

  const player = await findPublicPlayer(db, handle ? input.toLowerCase() : id, handle);
  if (player.kind !== "player") return player;

  const path = `/users/${player.segment}`;
  if (pathname === path) return player;

  const normalizing =
    pathname.endsWith("/") ||
    (handle && (!explicitHandle || input !== input.toLowerCase() || /%40/i.test(pathname)));
  return { kind: "redirect", path, status: normalizing ? 301 : 302 } as const;
}

export async function isPublicPlayerOwner(db: D1Database, viewer: string | undefined, id: string) {
  if (!viewer) return false;
  if (viewer === id) return true;
  return (
    (await db
      .prepare("SELECT 1 FROM account_merges WHERE source_account_id = ? AND target_account_id = ?")
      .bind(viewer, id)
      .first()) !== null
  );
}
