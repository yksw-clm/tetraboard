import type { Cookies } from "@sveltejs/kit";
import { readNoticeSeen, writeNoticeSeen } from "./header.ts";

export async function markNotificationsSeen(
  db: D1Database,
  accountId: string | null,
  cookies: Pick<Cookies, "get" | "set">,
  through: number,
  now = Date.now(),
) {
  const time = Math.min(through, now);
  if (accountId === null) {
    writeNoticeSeen(cookies, Math.max(readNoticeSeen(cookies) ?? 0, time));
    return;
  }
  await db
    .prepare(`
    INSERT INTO notification_state (account_id, seen_at)
    SELECT id, MAX(created_at, ?2) FROM accounts WHERE id = ?1
    ON CONFLICT (account_id) DO UPDATE SET seen_at = excluded.seen_at
    WHERE excluded.seen_at > notification_state.seen_at
  `)
    .bind(accountId, time)
    .run();
}
