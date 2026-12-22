import { activeSuspensionSql, type GameRoomRpc } from "@tetraboard/realtime-api";
import { logError } from "@tetraboard/error-log";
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
import { ACTION_RETENTION_MS, cleanupReports, REPORT_RETENTION_MS } from "../report/retention";
import type { ReportTarget } from "./reports";
import { accountIds } from "./user-detail";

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
      ON s.account_id = a.id AND ${activeSuspensionSql("s.ends_at", "?2")}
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
  const { results } = await db
    .prepare(`WITH seats AS (
      SELECT s.room_id, r.game_id, s.account_id
      FROM open_room_seats s JOIN open_rooms r ON r.room_id = s.room_id
      WHERE s.account_id IN (${accountIds})
      UNION
      SELECT room_id, game_id, account_id FROM rated_entries WHERE account_id IN (${accountIds})
    )
    SELECT room_id, MIN(game_id) AS game_id, json_group_array(DISTINCT account_id) AS accounts
    FROM seats GROUP BY room_id ORDER BY room_id`)
    .bind(id)
    .all<{ room_id: string; game_id: string; accounts: string }>();
  return results.map(({ accounts, ...room }) => ({
    ...room,
    playerIds: JSON.parse(accounts) as string[],
  }));
}

type SuspensionRooms = { getByName(name: string): Pick<GameRoomRpc, "suspendPlayer"> };

async function suspendSeats(db: D1Database, rooms: SuspensionRooms, id: string) {
  let seats: Awaited<ReturnType<typeof readSuspensionSeats>>;
  try {
    seats = await readSuspensionSeats(db, id);
  } catch {
    logError("room_suspend_failed", { entry: "readSuspensionSeats" });
    return false;
  }
  let succeeded = true;
  for (const { room_id: roomId, playerIds } of seats) {
    for (const playerId of playerIds) {
      try {
        const result = await rooms.getByName(roomId).suspendPlayer({ playerId });
        if (result.ok) continue;
      } catch {
        // ほかの席の処理も続ける。
      }
      logError("room_suspend_failed", { roomId });
      succeeded = false;
    }
  }
  return succeeded;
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
  rooms: SuspensionRooms,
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
    .prepare(`SELECT ${accountFlags} FROM accounts a WHERE a.id = ?`)
    .bind(id)
    .first<AccountFlags>();
  if (!account) return fail(400, { message: "利用を止められるユーザーを選んでください。" });
  const blocked = blockedReason(id, account, input);
  if (blocked) return fail(400, { message: blocked });

  // 解除は通報への対応ではないので、通報の状態は変えない（ADR 0130 決定 7）。
  const resolves = report && action === "suspend" ? report : undefined;
  const reportArgs = resolves ? reportBindings(resolves, now) : [];
  const openReports = resolves ? `(SELECT COUNT(*) FROM reports WHERE ${openReportScope})` : "0";
  const stillOpen = resolves ? `AND EXISTS (SELECT 1 FROM reports WHERE ${openReportScope})` : "";
  const actionId = crypto.randomUUID();
  const cleanup = [
    db
      .prepare(`DELETE FROM account_suspensions WHERE account_id IN (
      SELECT account_id FROM account_suspensions WHERE NOT ${activeSuspensionSql("ends_at", "?")} LIMIT 100
    )`)
      .bind(now),
    ...cleanupReports(db, now),
  ];
  const insertAction = `INSERT INTO moderation_actions
    (id, admin_id, action, target_kind, target_id, report_count, memo, detail, created_at)`;
  const statements = [...cleanup];
  if (suspension) {
    const detail = JSON.stringify(suspension);
    // 今の停止を記録してから同じ batch で書き換える。
    statements.push(
      db
        .prepare(`
        ${insertAction}
        SELECT ?, ?, 'suspend', 'account', a.id, ${openReports}, ?,
          CASE WHEN EXISTS (
            SELECT 1 FROM account_suspensions s WHERE s.account_id = a.id
              AND ${activeSuspensionSql("s.ends_at", "?")}
          ) THEN json_set(?, '$.changed', json('true')) ELSE ? END, ?
        FROM accounts a WHERE a.id = ?
          AND NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = a.id)
          ${stillOpen}
        RETURNING json_extract(detail, '$.changed') AS changed
      `)
        .bind(actionId, adminId, ...reportArgs, memo, now, detail, detail, now, id, ...reportArgs),
      db
        .prepare(`
        INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id)
        SELECT ?, ?, ?, ?, ? WHERE changes() = 1
        ON CONFLICT (account_id) DO UPDATE SET reason = excluded.reason,
          starts_at = excluded.starts_at, ends_at = excluded.ends_at, admin_id = excluded.admin_id
      `)
        .bind(id, suspension.reason, now, suspension.endsAt, adminId),
    );
  } else {
    statements.push(
      db
        .prepare(
          `DELETE FROM account_suspensions WHERE account_id = ? AND ${activeSuspensionSql("ends_at", "?")}`,
        )
        .bind(id, now),
      db
        .prepare(`
        ${insertAction}
        SELECT ?, ?, 'unsuspend', 'account', ?, 0, ?, NULL, ? WHERE changes() = 1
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
  const results = await db.batch<{ changed: number | null }>(statements);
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
  if (
    suspension &&
    !results[cleanup.length]?.results[0]?.changed &&
    !(await suspendSeats(db, rooms, id))
  ) {
    return { seatRemovalFailed: true } as const;
  }
  return null;
}
