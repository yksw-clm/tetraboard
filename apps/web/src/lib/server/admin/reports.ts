import { logError } from "@tetraboard/error-log";
import { isBoardId } from "#lib/board/id.ts";
import type { ChatStampId, GameRoomRpc } from "@tetraboard/realtime-api";
import { imageKinds, type ImageKind } from "#lib/images/kinds.ts";
import { resetName, revealStoredText, type ReportStatus } from "#lib/admin/presentation.ts";
import type { ReportReason, ReportTargetKind } from "#lib/report/reasons.ts";
import { loadPlayers } from "#lib/server/profile/players.ts";
import { ACTION_RETENTION_MS, cleanupReports, REPORT_RETENTION_MS } from "../report/retention";

export interface ReportTarget {
  kind: ReportTargetKind;
  id: string;
}

export function parseReportTarget(value: string | null): ReportTarget | null {
  if (!value) return null;
  const colon = value.indexOf(":");
  const kind = value.slice(0, colon);
  const id = value.slice(colon + 1);
  if (kind === "board_post") return isBoardId(id) ? { kind, id: id.toLowerCase() } : null;
  return (kind === "room_name" || kind === "account" || kind === "chat_message") && id
    ? { kind, id }
    : null;
}

interface ReportRow {
  avatar_image: string | null;
  cover_image: string | null;
  target_kind: ReportTargetKind;
  target_id: string;
  target_account_id: string | null;
  room_id: string | null;
  game_id: string | null;
  snapshot: string;
  created_at: number;
}

interface ReportSnapshot {
  name?: string;
  avatarImage?: string | null;
  message?: string | null;
  source?: "page";
  roomName?: string;
  hostId?: string | null;
  seat?: number;
  /** 発言（chat_message）の写し。 */
  playerId?: string;
  text?: string;
  stamp?: ChatStampId;
  body?: string;
  createdAt?: number;
  topicId?: number;
  topicKind?: "tournament" | "free" | "match";
  seq?: number;
  title?: string | null;
  status?: "waiting" | "playing" | "finished";
}

function present(row: ReportRow) {
  const snapshot: ReportSnapshot = JSON.parse(row.snapshot);
  const playerId = row.target_kind === "account" ? row.target_id : snapshot.playerId;
  return {
    kind: row.target_kind,
    id: row.target_id,
    roomId: row.room_id,
    gameId: row.game_id,
    createdAt: row.created_at,
    snapshot,
    playerId,
    name: snapshot.name ?? "",
  };
}

export async function openTargetCount(db: D1Database, now: number): Promise<number> {
  return (
    (await db
      .prepare(`SELECT COUNT(*) FROM (
    SELECT 1 FROM reports WHERE status = 'open' AND created_at >= ?
    GROUP BY target_kind, target_id
  )`)
      .bind(now - REPORT_RETENTION_MS)
      .first<number>("COUNT(*)")) ?? 0
  );
}

export async function listReports(db: D1Database, status: ReportStatus, now: number) {
  const { results } = await db
    .prepare(`
    WITH ranked AS (
      SELECT *, ROW_NUMBER() OVER (
        PARTITION BY target_kind, target_id ORDER BY created_at DESC, id DESC
      ) AS position
      FROM reports WHERE status = ?1 AND created_at >= ?2
    ), latest AS (
      SELECT * FROM ranked WHERE position = 1 ORDER BY created_at DESC, id DESC LIMIT 50
    ), reporters AS (
      SELECT DISTINCT rows.target_kind, rows.target_id,
        COALESCE(merges.target_account_id, rows.reporter_id) AS account_id
      FROM latest JOIN reports AS rows USING (target_kind, target_id)
      LEFT JOIN account_merges AS merges ON merges.source_account_id = rows.reporter_id
      WHERE rows.status = ?1 AND rows.created_at >= ?2
    ), counts AS (
      SELECT target_kind, target_id, COUNT(*) AS total, SUM(EXISTS (
        SELECT 1 FROM account_identities WHERE account_id = reporters.account_id
      )) AS members
      FROM reporters GROUP BY target_kind, target_id
    )
    SELECT latest.*, counts.members, counts.total - counts.members AS guests
    FROM latest JOIN counts USING (target_kind, target_id)
    ORDER BY latest.created_at DESC, latest.id DESC
  `)
    .bind(status, now - REPORT_RETENTION_MS)
    .all<ReportRow & { members: number; guests: number }>();
  const items = results.map((row) => ({
    ...present(row),
    members: row.members,
    guests: row.guests,
  }));
  const players = await loadPlayers(
    db,
    items.flatMap(({ playerId }) => (playerId ? [playerId] : [])),
  );
  return items.map((item) => ({
    ...item,
    currentName: item.playerId ? players.get(item.playerId)?.name : undefined,
  }));
}

export type Action =
  | "resolve"
  | "dismiss"
  | "reset_room_name"
  | "reset_display_name"
  | "reset_profile_message"
  | "hide_chat_message"
  | "unhide_chat_message"
  | ImageKind["resetAction"];

interface ActionRow {
  id: string;
  admin_id: string;
  action: Action | "suspend" | "unsuspend" | "board_ban" | "delete_board_post";
  memo: string | null;
  detail: string | null;
  created_at: number;
}

type ChatMessageState =
  | { kind: "shown" }
  | { kind: "hidden"; hiddenAt: number }
  | { kind: "room_gone" }
  | { kind: "message_gone" }
  | { kind: "unknown" };

async function readChatMessageState(
  rooms: { getByName(name: string): Pick<GameRoomRpc, "chatMessage"> },
  roomId: string | null,
  messageId: string,
): Promise<ChatMessageState> {
  if (!roomId) return { kind: "unknown" };
  try {
    const result = await rooms.getByName(roomId).chatMessage({ messageId });
    if (result.ok) {
      const { hiddenAt } = result.value;
      return hiddenAt === null ? { kind: "shown" } : { kind: "hidden", hiddenAt };
    }
    if (result.error.code === "room_not_found") return { kind: "room_gone" };
    if (result.error.code === "chat_message_not_found") return { kind: "message_gone" };
  } catch {
    return { kind: "unknown" };
  }
  return { kind: "unknown" };
}

export async function reportDetails(
  db: D1Database,
  rooms: { getByName(name: string): Pick<GameRoomRpc, "chatMessage"> },
  status: ReportStatus,
  target: ReportTarget,
  now: number,
) {
  const cutoff = now - REPORT_RETENTION_MS;
  const { results } = await db
    .prepare(`
    SELECT reports.*, COALESCE(merges.target_account_id, reports.reporter_id) AS account_id,
      deleted.account_id IS NOT NULL AS deleted,
      EXISTS (
        SELECT 1 FROM account_identities
        WHERE account_id = COALESCE(merges.target_account_id, reports.reporter_id)
      ) AS member
    FROM reports LEFT JOIN account_merges AS merges ON merges.source_account_id = reports.reporter_id
    LEFT JOIN deleted_accounts AS deleted ON deleted.account_id = reports.reporter_id
    WHERE status = ? AND target_kind = ? AND target_id = ? AND reports.created_at >= ?
    ORDER BY reports.created_at DESC, reports.id DESC
  `)
    .bind(status, target.kind, target.id, cutoff)
    .all<
      ReportRow & {
        id: string;
        account_id: string;
        member: number;
        deleted: number;
        reason: ReportReason;
        note: string | null;
      }
    >();
  const latest = results[0];
  if (!latest) return null;

  const { results: actions } =
    status === "open"
      ? { results: [] }
      : await db
          .prepare(`
    SELECT actions.id, actions.admin_id, actions.action, actions.memo, actions.created_at,
      CASE WHEN actions.action IN ('suspend', 'board_ban', 'delete_board_post') OR actions.created_at >= ?5 THEN actions.detail END AS detail
    FROM moderation_actions AS actions
    WHERE (
      (actions.target_kind = ?1 AND actions.target_id = ?2)
      OR (actions.action IN ('suspend', 'unsuspend', 'board_ban') AND actions.id IN (
        SELECT action_id FROM reports WHERE target_kind = ?1 AND target_id = ?2
          AND status = ?4 AND created_at >= ?5 AND action_id IS NOT NULL
      ))
    ) AND actions.created_at >= ?3
      AND (
        actions.action IN ('hide_chat_message', 'unhide_chat_message')
        OR (actions.action = 'dismiss') = (?4 = 'dismissed')
      )
    ORDER BY actions.created_at DESC, actions.id DESC
  `)
          // 対応の記録は 1 年見せる。対応前の名前、ひとこと、画像 ID は 180 日を過ぎたら見せない。
          .bind(target.kind, target.id, now - ACTION_RETENTION_MS, status, cutoff)
          .all<ActionRow>();
  const item = present(latest);
  const [players, currentProfile, boardPost, chatMessageState] = await Promise.all([
    loadPlayers(db, item.playerId ? [item.playerId] : []),
    // 公開の可否によらず、運営の操作で外れる画像を見せる。
    target.kind === "account"
      ? db
          .prepare(
            `SELECT cover_image, message FROM profiles WHERE account_id = ${mergedAccount("?1")}`,
          )
          .bind(target.id)
          .first<{ cover_image: string | null; message: string | null }>()
      : null,
    target.kind === "board_post"
      ? db
          .prepare(`SELECT p.deleted_by, t.title, t.deleted_at AS topic_deleted_at
          FROM board_posts p JOIN board_topics t ON t.id = p.topic_id WHERE p.id = ?`)
          .bind(target.id)
          .first<{
            deleted_by: "author" | "admin" | "account_deleted" | null;
            title: string | null;
            topic_deleted_at: number | null;
          }>()
      : null,
    target.kind === "chat_message" ? readChatMessageState(rooms, latest.room_id, target.id) : null,
  ]);
  const player = item.playerId ? players.get(item.playerId) : undefined;
  return {
    ...item,
    currentName: player?.name,
    currentAvatar: player?.avatar,
    currentCover: currentProfile?.cover_image ?? null,
    currentMessage: revealStoredText(currentProfile?.message ?? null),
    boardPost,
    chatMessageState,
    boardAuthorId: target.kind === "board_post" ? latest.target_account_id : null,
    reports: results.map((row) => ({
      id: row.id,
      accountId: row.account_id,
      member: row.member === 1,
      deleted: row.deleted === 1,
      reason: row.reason,
      note: row.note,
      name: present(row).name,
      message: present(row).snapshot.message,
      avatarImage: row.avatar_image,
      coverImage: row.cover_image,
      createdAt: row.created_at,
    })),
    actions,
  };
}

const mergedAccount = (param: string) => `COALESCE((SELECT target_account_id FROM account_merges
    WHERE source_account_id = ${param}), ${param})`;

export async function moderateReports(
  db: D1Database,
  rooms: { getByName(name: string): Pick<GameRoomRpc, "rename" | "snapshot"> },
  input: {
    target: ReportTarget;
    adminId: string;
    action: Action;
    memo: string | null;
    now: number;
  },
): Promise<"handled" | "already_handled" | "room_not_found" | "rename_failed"> {
  const { target, adminId, action, memo, now } = input;
  const open = "status = 'open' AND target_kind = ? AND target_id = ? AND created_at >= ?";
  const scope = [target.kind, target.id, now - REPORT_RETENTION_MS] as const;
  let detail: string | null = null;
  if (action === "reset_room_name") {
    const report = await db
      .prepare(`SELECT 1 FROM reports WHERE ${open} LIMIT 1`)
      .bind(...scope)
      .first();
    if (!report) return "already_handled";
    const room = rooms.getByName(target.id);
    const before = await room.snapshot({ playerId: null });
    if (!before.ok)
      return before.error.code === "room_not_found" ? "room_not_found" : "rename_failed";
    // 戻す名前は、通報の写しではなく、ルーム自身のゲームから作る。
    const after = await room.rename({ name: resetName(before.value.gameId) });
    if (!after.ok)
      return after.error.code === "room_not_found" ? "room_not_found" : "rename_failed";
    detail = JSON.stringify({ from: before.value.name, to: after.value.name });
  }

  const resetPlayerName = action === "reset_display_name";
  const resetMessage = action === "reset_profile_message";
  const imageKind = imageKinds.find((kind) => kind.resetAction === action);
  const profileColumn = resetPlayerName
    ? "display_name"
    : resetMessage
      ? "message"
      : imageKind?.column;
  if (profileColumn && target.kind !== "account") return "already_handled";
  // プロフィールの項目を外すときは、その理由の通報だけを片付ける。
  const reason = resetPlayerName
    ? "inappropriate_name"
    : resetMessage
      ? "inappropriate_message"
      : imageKind?.reportReason;
  const handled = reason ? `${open} AND reason = '${reason}'` : open;
  const profileAccount = mergedAccount("?5");
  const detailSql = resetPlayerName
    ? `(SELECT json_object('from', display_name) FROM profiles WHERE account_id = ${profileAccount})`
    : resetMessage
      ? `json_object('message', (SELECT message FROM profiles WHERE account_id = ${profileAccount}))`
      : imageKind
        ? `json_object('image', (SELECT ${imageKind.column} FROM profiles WHERE account_id = ${profileAccount}))`
        : null;
  const id = crypto.randomUUID();
  // 残っている未対応の行だけを、記録の追加と同じ batch で変更する。
  const written = await db.batch([
    ...cleanupReports(db, now),
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, room_id, report_count, memo, detail, created_at)
      SELECT ?1, ?2, ?3, ?4, ?5, CASE WHEN ?4 = 'room_name' THEN ?5 ELSE NULL END,
        COUNT(*), ?6,
        ${detailSql ?? "?7"}, ?8
      FROM reports WHERE ${handled} HAVING COUNT(*) > 0
    `)
      .bind(id, adminId, action, target.kind, target.id, memo, detail, now, ...scope),
    ...(profileColumn
      ? [
          db
            .prepare(`
      UPDATE profiles SET ${profileColumn} = NULL, updated_at = ?2
      WHERE account_id = ${mergedAccount("?1")} AND EXISTS (SELECT 1 FROM moderation_actions WHERE id = ?3)
    `)
            .bind(target.id, now, id),
        ]
      : []),
    ...(imageKind
      ? [
          db
            .prepare(`
        UPDATE ${imageKind.table} SET state = 'retired', retired_at = ?2
        WHERE account_id = ${mergedAccount("?1")} AND state <> 'retired'
          AND EXISTS (SELECT 1 FROM moderation_actions WHERE id = ?3)
      `)
            .bind(target.id, now, id),
        ]
      : []),
    db
      .prepare(`
      UPDATE reports SET status = ?, action_id = ?, handled_at = ? WHERE ${handled}
    `)
      .bind(action === "dismiss" ? "dismissed" : "resolved", id, now, ...scope),
  ]);
  // 片付けの文の数によらず、最後の文が状態の変更になる。
  return written.at(-1)!.meta.changes > 0 ? "handled" : "already_handled";
}

export async function hideChatMessage(
  db: D1Database,
  rooms: { getByName(name: string): Pick<GameRoomRpc, "hideChatMessage"> },
  {
    target,
    adminId,
    hidden,
    memo,
    now,
  }: {
    target: ReportTarget;
    adminId: string;
    hidden: boolean;
    memo: string | null;
    now: number;
  },
): Promise<"handled" | "not_found" | "room_gone" | "message_gone" | "failed"> {
  if (target.kind !== "chat_message") return "not_found";
  const cutoff = now - REPORT_RETENTION_MS;
  try {
    const roomId = await db
      .prepare(`
        SELECT room_id FROM reports
        WHERE target_kind = 'chat_message' AND target_id = ? AND created_at >= ?
        ORDER BY created_at DESC, id DESC LIMIT 1
      `)
      .bind(target.id, cutoff)
      .first<string>("room_id");
    if (!roomId) return "not_found";

    const result = await rooms.getByName(roomId).hideChatMessage({ messageId: target.id, hidden });
    if (!result.ok) {
      if (result.error.code === "room_not_found") return "room_gone";
      if (result.error.code === "chat_message_not_found") return "message_gone";
      return "failed";
    }

    const id = crypto.randomUUID();
    const action = hidden ? "hide_chat_message" : "unhide_chat_message";
    const open =
      "target_kind = 'chat_message' AND target_id = ?1 AND status = 'open' AND created_at >= ?2";
    await db.batch([
      ...cleanupReports(db, now),
      db
        .prepare(`
          INSERT INTO moderation_actions
            (id, admin_id, action, target_kind, target_id, room_id, report_count, memo, detail, created_at)
          VALUES (?3, ?4, ?5, 'chat_message', ?1, ?6,
            (SELECT COUNT(*) FROM reports WHERE ${open} AND ?7), ?8, NULL, ?9)
        `)
        .bind(target.id, cutoff, id, adminId, action, roomId, hidden ? 1 : 0, memo, now),
      ...(hidden
        ? [
            db
              .prepare(`
            UPDATE reports SET status = 'resolved', action_id = ?3, handled_at = ?4 WHERE ${open}
          `)
              .bind(target.id, cutoff, id, now),
          ]
        : []),
    ]);
    return "handled";
  } catch {
    logError("unexpected_error", { entry: "hideChatMessage" });
    return "failed";
  }
}
