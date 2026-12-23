import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import type { actionLabels, ReportStatus, UserTab } from "#lib/admin/presentation.ts";
import { parseMatchCursor, readRecentMatches } from "#lib/server/account/mypage.ts";
import {
  hiddenDisplayName,
  loadPlayers,
  ownProfile,
  type ProfileRow,
} from "#lib/server/profile/players.ts";
import type { ReportReason, ReportTargetKind } from "#lib/report/reasons.ts";
import { ACTION_RETENTION_MS, REPORT_RETENTION_MS } from "../report/retention";

export const accountIds =
  "SELECT ?1 UNION ALL SELECT source_account_id FROM account_merges WHERE target_account_id = ?1";
const pageSize = 20;

type ReportRow = {
  id: string;
  reason: ReportReason;
  target_kind: ReportTargetKind;
  target_id: string;
  room_name: string | null;
  status: ReportStatus;
  created_at: number;
  reporter_kind: string;
};

type ActionRow = {
  id: string;
  admin_id: string;
  action: keyof typeof actionLabels;
  target_kind: ReportTargetKind;
  report_count: number;
  memo: string | null;
  detail: string | null;
  created_at: number;
};

const reportsFor = (tab: "received" | "sent") =>
  `${tab === "received" ? "target_account_id" : "reporter_id"} IN (${accountIds}) AND created_at >= ?2`;
const actionTargets = `(
  (target_kind = 'account' AND target_id IN (${accountIds}))
  OR (target_kind = 'board_post' AND target_id IN (
    SELECT id FROM board_posts WHERE author_account_id IN (${accountIds})
  ))
  OR id IN (SELECT action_id FROM reports WHERE target_account_id IN (${accountIds}) AND action_id IS NOT NULL)
)`;

export async function findAdminUser(
  db: D1Database,
  id: string,
  tab: UserTab,
  before: string,
  now: number,
) {
  const account = await db
    .prepare(`
    WITH requested AS (SELECT ?1 AS id)
    SELECT a.id AS live_id, a.created_at, d.deleted_at, d.account_id IS NOT NULL AS deleted,
      COALESCE(p.display_name, legacy.display_name) AS display_name,
      p.handle, image.id AS avatar_image, p.avatar_preset,
      legacy.account_id IS NOT NULL AS record_only, m.target_account_id AS merged_into
    FROM requested r
    LEFT JOIN accounts a ON a.id = r.id
    LEFT JOIN profiles p ON p.account_id = r.id
    ${activeAvatarJoin()}
    LEFT JOIN legacy_record_accounts legacy ON legacy.account_id = r.id
    LEFT JOIN deleted_accounts d ON d.account_id = r.id
    LEFT JOIN account_merges m ON m.source_account_id = r.id
  `)
    .bind(id)
    .first<
      ProfileRow & {
        live_id: string | null;
        created_at: number;
        deleted_at: number;
        merged_into: string | null;
      }
    >();
  if (account?.merged_into) return { kind: "merged", id: account.merged_into } as const;
  if (!account || (!account.live_id && !account.deleted)) return { kind: "unknown" } as const;

  const reportCutoff = now - REPORT_RETENTION_MS;
  const actionCutoff = now - ACTION_RETENTION_MS;
  const deleted = Boolean(account.deleted);
  const cursor = parseMatchCursor(before);
  const pageClause = `AND (?3 IS NULL OR (created_at, id) < (?3, ?4))
    ORDER BY created_at DESC, id DESC LIMIT ${pageSize + 1}`;

  const [counts, liveDetails, content] = await Promise.all([
    db
      .prepare(`
      SELECT COUNT(DISTINCT match_id) AS matches, MAX(ended_at) AS last_match,
        (SELECT COUNT(*) FROM reports WHERE ${reportsFor("received")}) AS received,
        (SELECT COUNT(*) FROM reports WHERE ${reportsFor("sent")}) AS sent,
        (SELECT COUNT(*) FROM moderation_actions WHERE created_at >= ?3 AND ${actionTargets}) AS actions
      FROM match_players WHERE account_id IN (${accountIds}) AND ended_at IS NOT NULL
    `)
      .bind(id, reportCutoff, actionCutoff)
      .first<Record<UserTab, number> & { last_match: number | null }>(),
    deleted ? null : readLiveDetails(db, id),
    readTab(),
  ]);

  return {
    kind: "user",
    id,
    deleted,
    recordOnly: Boolean(account.record_only),
    profile: ownProfile(id, Boolean(liveDetails?.providers.length), account),
    storedName: revealStoredName(hiddenDisplayName(account)),
    at: deleted ? account.deleted_at : account.created_at,
    liveDetails,
    counts: {
      matches: counts!.matches,
      received: counts!.received,
      sent: counts!.sent,
      actions: counts!.actions,
    },
    lastMatchAt: counts!.last_match,
    content,
    hasCursor: cursor !== null,
  } as const;

  async function readTab() {
    if (tab === "matches") {
      const page = await readRecentMatches(db, id, cursor ?? undefined);
      return { tab, rows: page.matches, before: page.before } as const;
    }

    const pageBindings = [cursor?.endedAt ?? null, cursor?.id ?? null] as const;
    if (tab === "actions") {
      const { results } = await db
        .prepare(`
        SELECT id, admin_id, action, target_kind, report_count, memo, created_at,
          CASE WHEN action IN ('suspend', 'board_ban', 'delete_board_post') OR created_at >= ?5 THEN detail END AS detail
        FROM moderation_actions WHERE created_at >= ?2 AND ${actionTargets} ${pageClause}
      `)
        .bind(id, actionCutoff, ...pageBindings, reportCutoff)
        .all<ActionRow>();
      const page = slicePage(results);
      const admins = await loadPlayers(
        db,
        page.rows.map((row) => row.admin_id),
      );
      return {
        tab,
        ...page,
        rows: page.rows.map((row) => ({
          ...row,
          adminName: admins.get(row.admin_id)?.name ?? row.admin_id,
        })),
      } as const;
    }

    const { results } = await db
      .prepare(`
      SELECT id, reason, target_kind, target_id, status, created_at,
        CASE target_kind
          WHEN 'room_name' THEN json_extract(snapshot, '$.name')
          WHEN 'chat_message' THEN json_extract(snapshot, '$.roomName')
        END AS room_name,
        CASE
          WHEN EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = reporter_id) THEN '退会'
          WHEN EXISTS (
            SELECT 1 FROM account_identities
            WHERE account_id = COALESCE(
              (SELECT target_account_id FROM account_merges WHERE source_account_id = reporter_id), reporter_id
            )
          ) THEN 'ログイン'
          ELSE 'ゲスト'
        END AS reporter_kind
      FROM reports WHERE ${reportsFor(tab)} ${pageClause}
    `)
      .bind(id, reportCutoff, ...pageBindings)
      .all<ReportRow>();
    const page = slicePage(results);
    const targets = await loadPlayers(
      db,
      tab === "sent"
        ? page.rows.flatMap((row) => (row.target_kind === "account" ? [row.target_id] : []))
        : [],
    );
    return {
      tab,
      ...page,
      rows: page.rows.map((row) => ({ ...row, targetName: targets.get(row.target_id)?.name })),
    } as const;
  }
}

function slicePage<T extends { created_at: number; id: string }>(rows: T[]) {
  const page = rows.slice(0, pageSize);
  const last = page.at(-1);
  return {
    rows: page,
    before: last && rows.length > pageSize ? `${last.created_at}.${last.id}` : null,
  };
}

async function readLiveDetails(db: D1Database, id: string) {
  const [providers, merges, handles, rooms] = await Promise.all([
    db
      .prepare(
        "SELECT provider, created_at FROM account_identities WHERE account_id = ? ORDER BY provider",
      )
      .bind(id)
      .all<{ provider: string; created_at: number }>(),
    db
      .prepare(
        "SELECT source_account_id, merged_at FROM account_merges WHERE target_account_id = ? ORDER BY merged_at DESC, source_account_id",
      )
      .bind(id)
      .all<{ source_account_id: string; merged_at: number }>(),
    db
      .prepare(`SELECT h.handle FROM handle_history h LEFT JOIN profiles p ON p.account_id = h.account_id
      WHERE h.account_id = ? AND h.handle IS NOT p.handle ORDER BY h.claimed_at DESC, h.handle`)
      .bind(id)
      .all<{ handle: string }>(),
    readAdminSeats(db, id),
  ]);
  return {
    providers: providers.results,
    merges: merges.results,
    handles: handles.results,
    rooms: rooms.results,
  };
}

export type AdminUser = Extract<Awaited<ReturnType<typeof findAdminUser>>, { kind: "user" }>;

const storedNameMax = 100;

/** 表示で隠した名前を、見えない文字を `<U+XXXX>` にして、管理画面に出せる長さに切る。 */
export function revealStoredName(name: string | null): string | null {
  if (name === null) return null;
  const characters = Array.from(name);
  const shown = characters
    .slice(0, storedNameMax)
    .map((character) =>
      /[\p{Default_Ignorable_Code_Point}\p{Cf}\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(character)
        ? `<U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`
        : character,
    )
    .join("");
  return characters.length > storedNameMax ? shown + "…" : shown;
}

export function readAdminSeats(db: D1Database, id: string) {
  return db
    .prepare(`SELECT DISTINCT r.room_id, r.game_id, r.status
      FROM open_room_seats s JOIN open_rooms r ON r.room_id = s.room_id
      WHERE s.account_id IN (${accountIds}) ORDER BY r.room_id`)
    .bind(id)
    .all<{ room_id: string; game_id: string; status: "waiting" | "playing" }>();
}
