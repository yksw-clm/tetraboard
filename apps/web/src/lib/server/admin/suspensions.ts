import { fail } from "@sveltejs/kit";
import { parseReportNote } from "#lib/report/reasons.ts";
import {
  suspensionEnd,
  suspensionPeriods,
  suspensionReasons,
  type Suspension,
  type SuspensionPeriod,
  type SuspensionReason,
} from "#lib/suspension/options.ts";
import { activeSuspension } from "../account/suspension";
import { ACTION_RETENTION_MS, cleanupReports, REPORT_RETENTION_MS } from "../report/retention";
import type { ReportTarget } from "./reports";
import { accountIds, readAdminSeats } from "./user-detail";

const accountFlags = `EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = a.id) AS deleted,
  EXISTS (SELECT 1 FROM legacy_record_accounts WHERE account_id = a.id) AS record_only,
  EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = a.id) AS merged`;
const notChanged = "COALESCE(json_extract(detail, '$.changed'), 0) = 0";

type AccountFlags = { deleted: number; record_only: number; merged: number };
type Operator = { adminId: string; admins: ReadonlySet<string> };

function blockedReason(id: string, row: AccountFlags, operator: Operator) {
  if (id === operator.adminId) return "自分の利用は止められません。";
  if (operator.admins.has(id)) return "管理者は止められません。";
  if (row.deleted) return "退会した人は止められません。";
  if (row.record_only) return "旧版の記録だけの人は止められません。";
  if (row.merged) return "統合先のユーザーを選んでください。";
  return null;
}

export async function readAdminSuspension(
  db: D1Database,
  id: string,
  now: number,
  operator: Operator,
) {
  const row = await db
    .prepare(`
    SELECT ${accountFlags}, s.reason, s.ends_at, s.starts_at, s.admin_id,
      (SELECT COUNT(*) FROM moderation_actions
        WHERE action = 'suspend' AND ${notChanged} AND target_kind = 'account'
          AND target_id IN (${accountIds}) AND created_at >= ?3) AS count,
      (SELECT memo FROM moderation_actions
        WHERE action = 'suspend' AND target_kind = 'account' AND target_id = a.id
          AND created_at = s.starts_at AND admin_id = s.admin_id
        ORDER BY rowid DESC LIMIT 1) AS memo
    FROM accounts a LEFT JOIN account_suspensions s
      ON s.account_id = a.id AND ${activeSuspension("s.ends_at", "?2")}
    WHERE a.id = ?1
  `)
    .bind(id, now, now - ACTION_RETENTION_MS)
    .first<
      AccountFlags & {
        reason: SuspensionReason | null;
        ends_at: number | null;
        starts_at: number;
        admin_id: string;
        count: number;
        memo: string | null;
      }
    >();
  if (!row) return null;
  const active =
    row.reason === null
      ? null
      : {
          reason: row.reason,
          endsAt: row.ends_at,
          startsAt: row.starts_at,
          adminId: row.admin_id,
          memo: row.memo,
        };
  return { active, count: row.count, blocked: blockedReason(id, row, operator), now };
}
export type AdminSuspension = NonNullable<Awaited<ReturnType<typeof readAdminSuspension>>>;

export async function readSuspensionSeats(db: D1Database, id: string) {
  const [seats, rated] = await Promise.all([
    readAdminSeats(db, id),
    db
      .prepare(`SELECT DISTINCT room_id, game_id FROM rated_entries WHERE account_id IN (${accountIds})
      ORDER BY room_id`)
      .bind(id)
      .all<{ room_id: string; game_id: string }>(),
  ]);
  return [
    ...new Map([...seats.results, ...rated.results].map((room) => [room.room_id, room])).values(),
  ];
}

const reportScope = "target_kind = ? AND target_id = ? AND created_at >= ?";
const openReportScope = `status = 'open' AND ${reportScope}`;
const reportBindings = (target: ReportTarget, now: number) =>
  [target.kind, target.id, now - REPORT_RETENTION_MS] as const;

export async function reportSuspensionAccount(
  db: D1Database,
  target: ReportTarget,
  now: number,
  openOnly: boolean,
) {
  if (target.kind !== "chat_message" && target.kind !== "account") return null;
  const row = await db
    .prepare(`
    SELECT COALESCE(m.target_account_id, r.target_account_id) AS id
    FROM reports r LEFT JOIN account_merges m ON m.source_account_id = r.target_account_id
    WHERE ${openOnly ? openReportScope : reportScope}
    ORDER BY r.created_at DESC, r.id DESC LIMIT 1
  `)
    .bind(...reportBindings(target, now))
    .first<{ id: string | null }>();
  return row?.id ?? null;
}

type SuspensionAction = "suspend" | "unsuspend";

export async function moderateSuspension(
  db: D1Database,
  input: Operator & {
    id: string;
    action: SuspensionAction;
    form: FormData;
    now: number;
    report?: ReportTarget;
  },
) {
  const { id, adminId, action, form, now, report } = input;
  const memo = parseReportNote(form.get("memo") ?? undefined, 500);
  if (memo === undefined)
    return fail(400, {
      message: "運営メモは改行以外の制御文字を使わず、500 文字以内で入力してください。",
    });

  let suspension: Suspension | null = null;
  if (action === "suspend") {
    const reason = form.get("reason");
    const period = form.get("period");
    if (
      typeof reason !== "string" ||
      !Object.hasOwn(suspensionReasons, reason) ||
      typeof period !== "string" ||
      !Object.hasOwn(suspensionPeriods, period)
    ) {
      return fail(400, { message: "理由と期間を選んでください。" });
    }
    suspension = {
      reason: reason as SuspensionReason,
      endsAt: suspensionEnd(period as SuspensionPeriod, now),
    };
  }

  const account = await db
    .prepare(`SELECT ${accountFlags}, EXISTS (
      SELECT 1 FROM account_suspensions s WHERE s.account_id = a.id
        AND ${activeSuspension("s.ends_at", "?2")}
    ) AS active FROM accounts a WHERE a.id = ?1`)
    .bind(id, now)
    .first<AccountFlags & { active: number }>();
  if (!account) return fail(400, { message: "利用を止められるユーザーを選んでください。" });
  const blocked = blockedReason(id, account, input);
  if (blocked) return fail(400, { message: blocked });

  // 解除は通報への対応ではないので、通報の状態は変えない（ADR 0130 決定 7）。
  const resolves = report && action === "suspend" ? report : undefined;
  const reportArgs = resolves ? reportBindings(resolves, now) : [];
  const openReports = resolves ? `(SELECT COUNT(*) FROM reports WHERE ${openReportScope})` : "0";
  const stillOpen = resolves ? `AND EXISTS (SELECT 1 FROM reports WHERE ${openReportScope})` : "";
  const actionId = crypto.randomUUID();
  const write = suspension
    ? db
        .prepare(`
      INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id)
      SELECT id, ?, ?, ?, ? FROM accounts
      WHERE id = ?
        AND NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = accounts.id)
        ${stillOpen}
      ON CONFLICT (account_id) DO UPDATE SET reason = excluded.reason,
        starts_at = excluded.starts_at, ends_at = excluded.ends_at, admin_id = excluded.admin_id
    `)
        .bind(suspension.reason, now, suspension.endsAt, adminId, id, ...reportArgs)
    : db
        .prepare(
          `DELETE FROM account_suspensions WHERE account_id = ? AND ${activeSuspension("ends_at", "?")}`,
        )
        .bind(id, now);
  const cleanup = [
    db
      .prepare(`DELETE FROM account_suspensions WHERE account_id IN (
      SELECT account_id FROM account_suspensions WHERE NOT ${activeSuspension("ends_at", "?")} LIMIT 100
    )`)
      .bind(now),
    ...cleanupReports(db, now),
  ];
  const statements = [
    ...cleanup,
    write,
    db
      .prepare(`
      INSERT INTO moderation_actions (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)
      SELECT ?, ?, ?, 'account', ?, ${openReports}, ?, ?, ? WHERE changes() = 1
    `)
      .bind(
        actionId,
        adminId,
        action,
        id,
        ...reportArgs,
        memo,
        suspension
          ? JSON.stringify(account.active ? { ...suspension, changed: true } : suspension)
          : null,
        now,
      ),
  ];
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
        action === "unsuspend"
          ? "すでに解除されています。"
          : resolves
            ? "すでに対応されています。"
            : "利用を止められるユーザーを選んでください。",
    });
  }
  return null;
}
