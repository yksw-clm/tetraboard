import { activeSuspension } from "../account/suspension";
import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import { textSkeleton, type GameRoomRpc } from "@tetraboard/realtime-api";
import { isDefaultNameShape } from "#lib/profile/rules.ts";
import { loadPlayers, ownProfile, type ProfileRow } from "#lib/server/profile/players.ts";
import { REPORT_RETENTION_MS } from "../report/retention";

export async function findAdminRoom(
  rooms: { getByName(name: string): Pick<GameRoomRpc, "snapshot"> },
  id: string,
  db: D1Database,
) {
  const result = await rooms.getByName(id).snapshot({ playerId: null });
  if (!result.ok) return null;
  const { name, gameId, status, seats } = result.value;
  const players = seats.flatMap((seat) => (seat?.kind === "human" ? [seat.playerId] : []));
  return { profiles: await loadPlayers(db, players), name, gameId, status, players };
}

export const userSearchLimit = 50;

export function isInternalId(query: string) {
  return /^(?:[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|[a-z0-9]{32})$/i.test(query);
}

const escapeLike = (input: string) => input.replace(/[\\%_]/g, "\\$&");

export async function searchAdminUsers(db: D1Database, query: string, now: number) {
  const input = query.replace(/^@/, "");
  if (!input) return { users: [], limited: false };
  const exact = isInternalId(query);
  const handle = /^[a-z0-9_]+$/i.test(input) ? escapeLike(input.toLowerCase()) + "%" : null;
  const fallback = isDefaultNameShape(input) ? textSkeleton(input) : null;
  // 未設定の名前の形での一致。保存された名前が今の決まりを通らない人も未設定として表示するので、
  // SQL では名前の有無を見ず、あとで表示の名前が未設定の人だけを残す（ADR 0087 決定 6）。
  const shapeMatch = `(substr(a.id, -4) = ?3
    AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) = ?4)`;
  const nameMatch = String.raw`COALESCE(p.display_name, legacy.display_name) LIKE ?1 ESCAPE '\'`;
  const live = exact
    ? "a.id = COALESCE((SELECT target_account_id FROM account_merges WHERE source_account_id = ?1), ?1)"
    : String.raw`(${nameMatch} OR p.handle LIKE ?2 ESCAPE '\'
        OR old.account_id IS NOT NULL OR ${shapeMatch})`;
  const deleted = exact ? "d.account_id = ?1" : "old.account_id IS NOT NULL";
  const oldHandles = exact
    ? "SELECT NULL AS account_id, NULL AS handle WHERE 0"
    : String.raw`SELECT h.account_id, MIN(h.handle) AS handle
        FROM handle_history h LEFT JOIN profiles p ON p.account_id = h.account_id
        WHERE h.handle LIKE ?2 ESCAPE '\' AND h.handle IS NOT p.handle GROUP BY h.account_id`;
  const { results } = await db
    .prepare(`
    WITH old_handles AS (${oldHandles}), found AS (
      SELECT a.id AS id, a.created_at AS at, 0 AS deleted,
        COALESCE(p.display_name, legacy.display_name) AS display_name,
        p.handle, image.id AS avatar_image, p.avatar_preset,
        legacy.account_id IS NOT NULL AS record_only,
        old.handle AS old_handle,
        ${
          exact
            ? "0"
            : String.raw`NOT (COALESCE(${nameMatch}, 0)
          OR COALESCE(p.handle LIKE ?2 ESCAPE '\', 0) OR old.account_id IS NOT NULL)`
        } AS shape_only,
        EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) AS member
      FROM accounts a LEFT JOIN profiles p ON p.account_id = a.id
      ${activeAvatarJoin()}
      LEFT JOIN legacy_record_accounts legacy ON legacy.account_id = a.id
      LEFT JOIN old_handles old ON old.account_id = a.id WHERE ${live}
      UNION ALL
      SELECT d.account_id, d.deleted_at, 1, NULL, NULL, NULL, NULL, 0, old.handle, 0, 0
      FROM deleted_accounts d LEFT JOIN old_handles old ON old.account_id = d.account_id
      WHERE ${deleted}
      ORDER BY deleted, at DESC, id LIMIT ${userSearchLimit + 1}
    )
    SELECT found.*,
      (SELECT COUNT(DISTINCT match_id) FROM match_players WHERE account_id IN (
        SELECT found.id UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = found.id
      ) AND ended_at IS NOT NULL) AS match_count,
      (SELECT COUNT(*) FROM reports WHERE target_account_id IN (
        SELECT found.id UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = found.id
      ) AND created_at >= ${exact ? "?2" : "?5"}) AS received_count, suspension.account_id IS NOT NULL AS suspended
    FROM found LEFT JOIN account_suspensions suspension
      ON suspension.account_id = found.id AND ${activeSuspension("suspension.ends_at", exact ? "?3" : "?6")}
    ORDER BY deleted, at DESC, id
  `)
    .bind(
      ...(exact
        ? [query, now - REPORT_RETENTION_MS, now]
        : [
            "%" + escapeLike(input) + "%",
            handle,
            fallback?.slice(-4) ?? null,
            Number(fallback?.startsWith("プレイヤー") ?? false),
            now - REPORT_RETENTION_MS,
            now,
          ]),
    )
    .all<
      ProfileRow & {
        id: string;
        at: number;
        member: number;
        deleted: number;
        old_handle: string | null;
        shape_only: number;
        match_count: number;
        received_count: number;
        suspended: number;
      }
    >();
  const rows = results.filter(
    (row) => !row.shape_only || !ownProfile(row.id, Boolean(row.member), row).nameSet,
  );
  return {
    users: rows.slice(0, userSearchLimit).map((row) => ({
      id: row.id,
      at: row.at,
      deleted: Boolean(row.deleted),
      member: Boolean(row.member),
      recordOnly: Boolean(row.record_only),
      profile: ownProfile(row.id, Boolean(row.member), row),
      oldHandle: row.old_handle,
      matchCount: row.match_count,
      receivedCount: row.received_count,
      suspended: Boolean(row.suspended),
    })),
    limited: results.length > userSearchLimit,
  };
}

export type AdminUserSummary = Awaited<ReturnType<typeof searchAdminUsers>>["users"][number];
