import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import { autoAvatar, isAvatarPresetId } from "#lib/profile/avatars.ts";
import type { OwnProfile, PlayerProfile } from "#lib/profile/players.ts";
import { defaultName, deletedPlayerName, parseDisplayName } from "#lib/profile/rules.ts";

export type ProfileRow = {
  display_name: string | null;
  avatar_preset: string | null;
  avatar_image: string | null;
  handle: string | null;
  deleted?: number;
  record_only?: number;
};

/**
 * 保存されているが、今の決まりを通らないので表示では未設定として扱う名前（ADR 0087 決定 6）。
 * 管理画面で元の値を見せるために使う。通る名前や未設定なら null。
 */
export function hiddenDisplayName(row?: ProfileRow): string | null {
  const stored = row?.display_name ?? null;
  return stored !== null && !row?.deleted && parseDisplayName(stored) === null ? stored : null;
}

export function ownProfile(id: string, member: boolean, row?: ProfileRow): OwnProfile {
  if (row?.deleted) {
    return {
      name: deletedPlayerName,
      avatar: { kind: "preset", id: autoAvatar(id) },
      handle: null,
      nameSet: false,
    };
  }
  const name = parseDisplayName(row?.display_name);
  const preset = isAvatarPresetId(row?.avatar_preset) ? row.avatar_preset : autoAvatar(id);
  return {
    name: name ?? defaultName(id, member),
    avatar: row?.avatar_image
      ? { kind: "image", id: row.avatar_image, fallback: preset }
      : { kind: "preset", id: preset },
    handle: member ? (row?.handle ?? null) : null,
    nameSet: name !== null,
  };
}

async function loadRows(db: D1Database, ids: readonly string[]) {
  const { results } = await db
    .prepare(`
    WITH ids AS (
      SELECT DISTINCT value AS source_id FROM json_each(?)
    )
    SELECT ids.source_id, COALESCE(m.target_account_id, ids.source_id) AS id,
      COALESCE(p.display_name, legacy.display_name) AS display_name,
      image.id AS avatar_image, p.avatar_preset, p.handle,
      legacy.account_id IS NOT NULL AS record_only,
      d.account_id IS NOT NULL OR target_deleted.account_id IS NOT NULL AS deleted,
      EXISTS (SELECT 1 FROM account_identities i WHERE i.account_id = COALESCE(m.target_account_id, ids.source_id)) AS member
    FROM ids
    LEFT JOIN account_merges m ON m.source_account_id = ids.source_id
    LEFT JOIN profiles p ON p.account_id = COALESCE(m.target_account_id, ids.source_id)
      ${activeAvatarJoin()}
    LEFT JOIN legacy_record_accounts legacy ON legacy.account_id = COALESCE(m.target_account_id, ids.source_id)
    LEFT JOIN deleted_accounts d ON d.account_id = ids.source_id
    LEFT JOIN deleted_accounts target_deleted ON target_deleted.account_id = m.target_account_id
  `)
    .bind(JSON.stringify(ids))
    .all<ProfileRow & { source_id: string; id: string; member: number }>();
  return results;
}

export async function loadPlayers(
  db: D1Database,
  ids: readonly string[],
): Promise<Map<string, PlayerProfile>> {
  if (ids.length === 0) return new Map();
  return new Map(
    (await loadRows(db, ids)).map((row) => {
      const { name, avatar, handle } = ownProfile(row.id, Boolean(row.member), row);
      return [
        row.source_id,
        {
          name,
          avatar,
          handle,
          deleted: Boolean(row.deleted),
          ...(row.record_only ? { recordOnly: true } : {}),
        },
      ];
    }),
  );
}

export async function loadOwnProfile(db: D1Database, accountId: string): Promise<OwnProfile> {
  const [row] = await loadRows(db, [accountId]);
  return ownProfile(row?.id ?? accountId, Boolean(row?.member), row);
}
