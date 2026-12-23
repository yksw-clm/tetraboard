import { activeSuspensionSql } from "@tetraboard/realtime-api";
import { fail } from "@sveltejs/kit";
import { parseReportNote } from "#lib/report/reasons.ts";
import {
  suspensionEnd,
  suspensionPeriods,
  type SuspensionPeriod,
} from "#lib/suspension/options.ts";
import { ACTION_RETENTION_MS, cleanupReports, REPORT_RETENTION_MS } from "../report/retention";
import {
  accountFlags,
  blockedReason,
  openReportScope,
  reportBindings,
  type AccountFlags,
  type Operator,
} from "./suspensions";

const boardAccountFlags = `${accountFlags},
  EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) AS member`;
type BoardAccountFlags = AccountFlags & { member: number };

function boardBlockedReason(id: string, row: BoardAccountFlags, operator: Operator) {
  return (
    blockedReason(id, row, operator) ?? (row.member ? null : "ゲストは書けないので止めません。")
  );
}

export async function readAdminBoardBan(
  db: D1Database,
  id: string,
  now: number,
  operator: Operator,
) {
  const row = await db
    .prepare(`
    SELECT ${boardAccountFlags}, b.ends_at, b.created_at, b.admin_id,
      (SELECT COUNT(*) FROM moderation_actions
        WHERE action = 'board_ban' AND target_kind = 'account' AND target_id = a.id
          AND COALESCE(json_extract(detail, '$.changed'), 0) = 0 AND created_at >= ?3) AS count,
      (SELECT memo FROM moderation_actions
        WHERE action = 'board_ban' AND target_kind = 'account' AND target_id = a.id
        ORDER BY created_at DESC, rowid DESC LIMIT 1) AS memo
    FROM accounts a LEFT JOIN board_posting_bans b
      ON b.account_id = a.id AND ${activeSuspensionSql("b.ends_at", "?2")}
    WHERE a.id = ?1
  `)
    .bind(id, now, now - ACTION_RETENTION_MS)
    .first<
      BoardAccountFlags & {
        ends_at: number | null;
        created_at: number | null;
        admin_id: string;
        count: number;
        memo: string | null;
      }
    >();
  if (!row) return null;
  const active =
    row.created_at === null
      ? null
      : {
          endsAt: row.ends_at,
          startsAt: row.created_at,
          adminId: row.admin_id,
          memo: row.memo,
        };
  return {
    active,
    count: row.count,
    lastMemo: row.memo,
    blocked: boardBlockedReason(id, row, operator),
    now,
  };
}

export type AdminBoardBan = NonNullable<Awaited<ReturnType<typeof readAdminBoardBan>>>;

export async function boardReportAuthor(db: D1Database, postId: string, now: number) {
  return db
    .prepare(`
    SELECT target_account_id FROM reports
    WHERE target_kind = 'board_post' AND target_id = ? AND created_at >= ?
    ORDER BY created_at DESC, id DESC LIMIT 1
  `)
    .bind(postId, now - REPORT_RETENTION_MS)
    .first<string>("target_account_id");
}

export async function moderateBoardBan(
  db: D1Database,
  input: Operator & {
    id: string;
    action: "boardBan" | "boardUnban";
    form: FormData;
    now: number;
    report?: { kind: "board_post"; id: string };
  },
) {
  const { id, adminId, action, form, now, report } = input;
  const memo = parseReportNote(form.get("memo") ?? undefined, 500);
  if (memo === undefined)
    return fail(400, {
      message: "運営メモは改行以外の制御文字を使わず、500 文字以内で入力してください。",
    });

  let endsAt: number | null = null;
  if (action === "boardBan") {
    const period = form.get("period");
    if (typeof period !== "string" || !Object.hasOwn(suspensionPeriods, period))
      return fail(400, { message: "期間を選んでください。" });
    endsAt = suspensionEnd(period as SuspensionPeriod, now);
  }

  const account = await db
    .prepare(`SELECT ${boardAccountFlags} FROM accounts a WHERE a.id = ?`)
    .bind(id)
    .first<BoardAccountFlags>();
  if (!account) return fail(400, { message: "掲示板の投稿を止められるユーザーを選んでください。" });
  const blocked = boardBlockedReason(id, account, input);
  if (blocked) return fail(400, { message: blocked });

  // 解除は通報への対応ではないので、通報の状態は変えない（ADR 0130 決定 7）。
  const resolves = report && action === "boardBan" ? report : undefined;
  const reportArgs = resolves ? reportBindings(resolves, now) : [];
  const openReports = resolves ? `(SELECT COUNT(*) FROM reports WHERE ${openReportScope})` : "0";
  const actionId = crypto.randomUUID();
  const cleanup = [
    db
      .prepare(`DELETE FROM board_posting_bans WHERE account_id IN (
      SELECT account_id FROM board_posting_bans WHERE NOT ${activeSuspensionSql("ends_at", "?")} LIMIT 100
    )`)
      .bind(now),
    ...cleanupReports(db, now),
  ];
  const insertAction = `INSERT INTO moderation_actions
    (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)`;
  const statements = [...cleanup];
  if (action === "boardBan") {
    const detail = JSON.stringify({ endsAt, changed: false });
    // 今の停止を記録してから同じ batch で書き換える。
    statements.push(
      db
        .prepare(`
        ${insertAction}
        SELECT ?, ?, 'board_ban', 'account', a.id, ${openReports}, ?,
          CASE WHEN EXISTS (
            SELECT 1 FROM board_posting_bans s WHERE s.account_id = a.id
              AND ${activeSuspensionSql("s.ends_at", "?")}
          ) THEN json_set(?, '$.changed', json('true')) ELSE ? END, ?
        FROM accounts a WHERE a.id = ?
          AND NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = a.id)
          AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id)
          AND NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = a.id)
      `)
        .bind(actionId, adminId, ...reportArgs, memo, now, detail, detail, now, id),
      db
        .prepare(`
        INSERT INTO board_posting_bans (account_id, created_at, ends_at, admin_id)
        SELECT ?, ?, ?, ? WHERE changes() = 1
        ON CONFLICT (account_id) DO UPDATE SET created_at = excluded.created_at, ends_at = excluded.ends_at, admin_id = excluded.admin_id
      `)
        .bind(id, now, endsAt, adminId),
    );
  } else {
    statements.push(
      db
        .prepare(
          `DELETE FROM board_posting_bans WHERE account_id = ? AND ${activeSuspensionSql("ends_at", "?")}`,
        )
        .bind(id, now),
      db
        .prepare(`
        ${insertAction}
        SELECT ?, ?, 'board_unban', 'account', ?, 0, ?, NULL, ? WHERE changes() = 1
      `)
        .bind(actionId, adminId, id, memo, now),
    );
  }
  if (resolves) {
    statements.push(
      db
        .prepare(`
      UPDATE reports SET status = 'resolved', action_id = ?, handled_at = ?
      WHERE ${openReportScope} AND EXISTS (SELECT 1 FROM moderation_actions WHERE id = ?)
    `)
        .bind(actionId, now, ...reportArgs, actionId),
    );
  }
  const results = await db.batch(statements);
  if (results[cleanup.length]?.meta.changes !== 1) {
    return fail(409, {
      message:
        action === "boardUnban"
          ? "すでに解除されています。"
          : "掲示板の投稿を止められるユーザーを選んでください。",
    });
  }
  return null;
}
