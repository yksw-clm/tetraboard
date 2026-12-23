import type { NotificationSetting, NotificationSettings } from "#lib/notifications/types.ts";

export async function notificationContext(db: D1Database, accountId: string) {
  return db
    .prepare(`
    SELECT COALESCE(s.seen_at, a.created_at) AS seen_at,
      COALESCE(s.announcements, 1) AS announcements, COALESCE(s.tournaments, 1) AS tournaments,
      COALESCE(s.replies, 1) AS replies,
      EXISTS (SELECT 1 FROM account_identities WHERE account_id = a.id) AS member
    FROM accounts a LEFT JOIN notification_state s ON s.account_id = a.id WHERE a.id = ?
  `)
    .bind(accountId)
    .first<{
      seen_at: number;
      announcements: number;
      tournaments: number;
      replies: number;
      member: number;
    }>();
}

export async function readNotificationSettings(db: D1Database, accountId: string | null) {
  const row = accountId === null ? null : await notificationContext(db, accountId);
  const settings: NotificationSettings = {
    announcements: Boolean(row?.announcements ?? true),
    tournaments: Boolean(row?.tournaments ?? true),
    replies: Boolean(row?.replies ?? true),
  };
  return { canSave: row !== null, member: Boolean(row?.member), settings };
}

export async function updateNotificationSetting(
  db: D1Database,
  accountId: string,
  setting: NotificationSetting,
  enabled: boolean,
) {
  const write = db
    .prepare(`
    INSERT INTO notification_state (account_id, seen_at, ${setting})
    SELECT id, created_at, ?2 FROM accounts WHERE id = ?1
      ${setting === "replies" ? "AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1)" : ""}
    ON CONFLICT (account_id) DO UPDATE SET ${setting} = excluded.${setting}
  `)
    .bind(accountId, Number(enabled));
  if (enabled || setting === "announcements") return Boolean((await write.run()).meta.changes);
  const [written] = await db.batch([
    write,
    db
      .prepare("DELETE FROM notifications WHERE account_id = ? AND kind = ? AND changes() = 1")
      .bind(accountId, setting === "tournaments" ? "tournament" : "reply"),
  ]);
  return Boolean(written?.meta.changes);
}
