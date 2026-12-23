import { isPremium, premiumUntilSql } from "#lib/server/premium/entitlement.ts";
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
  premium_until?: number | null;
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

export type LoadedRow = ProfileRow & {
  source_id: string;
  id: string;
  member: number;
  message: string | null;
};

/** `ids` は、列 `source_id` に読みたい内部 ID を返す SELECT。ほかの列も結果に含める。 */
export function profileRows(db: D1Database, ids: string, orderBy = "") {
  return db.prepare(`
    WITH ids AS (${ids})
    SELECT ids.*, COALESCE(m.target_account_id, ids.source_id) AS id,
      COALESCE(p.display_name, legacy.display_name) AS display_name,
      image.id AS avatar_image, p.avatar_preset, p.handle, p.message,
      ${premiumUntilSql("COALESCE(m.target_account_id, ids.source_id)")} AS premium_until,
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
    ${orderBy}
  `);
}

async function loadRows(db: D1Database, ids: readonly string[]) {
  const { results } = await profileRows(db, "SELECT DISTINCT value AS source_id FROM json_each(?)")
    .bind(JSON.stringify(ids))
    .all<LoadedRow>();
  return results;
}

const matchPlayerIds = (where: string) => `
    SELECT DISTINCT COALESCE(merges.target_account_id, seat.account_id) AS source_id
    FROM match_players seat
    JOIN matches ON matches.id = seat.match_id
    LEFT JOIN account_merges merges ON merges.source_account_id = seat.account_id
    WHERE seat.kind = 'human' AND ${where}`;

/**
 * 公開 ID の対局の、人の席（統合先の内部 ID）のプロフィールを読む文。席を読む文と同じ batch に入れて、
 * D1 への往復を 1 回にする（docs/performance.md）。結果は `readPlayers` で読む。
 */
export function publicMatchPlayersStatement(db: D1Database, publicId: string) {
  return profileRows(db, matchPlayerIds("matches.public_id = ?1")).bind(publicId);
}

/** 内部 ID で選んだ対局の、人の席のプロフィールを読む文。使い方は `publicMatchPlayersStatement` と同じ。 */
export function matchesPlayersStatement(db: D1Database, matchIds: readonly string[]) {
  return profileRows(db, matchPlayerIds("matches.id IN (SELECT value FROM json_each(?1))")).bind(
    JSON.stringify(matchIds),
  );
}

/** 対局の席のプロフィールを読む文の結果を、内部 ID ごとのプロフィールにする。 */
export function readPlayers(
  rows: readonly unknown[],
  now = Date.now(),
): Map<string, PlayerProfile> {
  return new Map(
    (rows as LoadedRow[]).map((row) => {
      const { name, avatar, handle } = ownProfile(row.id, Boolean(row.member), row);
      return [
        row.source_id,
        {
          name,
          avatar,
          handle,
          deleted: Boolean(row.deleted),
          ...(row.record_only ? { recordOnly: true } : {}),
          ...(!row.deleted && isPremium(row.premium_until ?? null, now) ? { premium: true } : {}),
        },
      ];
    }),
  );
}

export async function loadPlayers(
  db: D1Database,
  ids: readonly string[],
): Promise<Map<string, PlayerProfile>> {
  if (ids.length === 0) return new Map();
  return readPlayers(await loadRows(db, ids));
}

export async function loadOwnProfile(db: D1Database, accountId: string): Promise<OwnProfile> {
  const [row] = await loadRows(db, [accountId]);
  return ownProfile(row?.id ?? accountId, Boolean(row?.member), row);
}
