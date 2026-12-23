import type { Cookies } from "@sveltejs/kit";

export const notificationLifetime = 90 * 24 * 60 * 60 * 1000;
const cookie = "notice_seen";

export function readNoticeSeen(cookies: Pick<Cookies, "get">) {
  const value = cookies.get(cookie);
  if (value === undefined || !/^\d+$/.test(value)) return null;
  const time = Number(value);
  return Number.isSafeInteger(time) ? time : null;
}

export function writeNoticeSeen(cookies: Pick<Cookies, "set">, time: number) {
  cookies.set(cookie, String(time), {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 400 * 24 * 60 * 60,
  });
}

const latestAnnouncement = `SELECT first_published_at FROM announcements INDEXED BY announcements_bell
  WHERE published = 1 ORDER BY first_published_at DESC LIMIT 1`;

export function accountUnreadStatement(db: D1Database, accountId: string, now: number) {
  return db
    .prepare(`
    SELECT MAX(
      CASE WHEN COALESCE(s.announcements, 1) = 1 THEN COALESCE((${latestAnnouncement}), 0) ELSE 0 END,
      COALESCE((
        SELECT created_at FROM notifications INDEXED BY notifications_account_created
        WHERE account_id = ?1 ORDER BY created_at DESC LIMIT 1
      ), 0)
    ) > MAX(?2, COALESCE(
      s.seen_at, (SELECT created_at FROM accounts WHERE id = ?1), 0
    )) AS unread
    FROM (SELECT 1) LEFT JOIN notification_state s ON s.account_id = ?1
  `)
    .bind(accountId, now - notificationLifetime);
}

export async function readUnread(
  db: D1Database,
  accountId: string | null,
  cookies: Pick<Cookies, "get" | "set">,
  now = Date.now(),
) {
  if (accountId !== null)
    return Boolean(await accountUnreadStatement(db, accountId, now).first<number>("unread"));
  const seen = readNoticeSeen(cookies);
  if (seen === null) {
    writeNoticeSeen(cookies, now);
    return false;
  }
  const latest = await db.prepare(latestAnnouncement).first<number>("first_published_at");
  return latest !== null && latest > Math.max(seen, now - notificationLifetime);
}
