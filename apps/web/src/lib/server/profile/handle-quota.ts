import type { HandleClaim } from "#lib/profile/handle-quota.ts";

export async function readHandleClaims(
  db: D1Database,
  accountId: string,
  requestedHandle: string | null = null,
) {
  const { results } = await db
    .prepare(`
    SELECT handle, claimed_at, account_id FROM handle_history
    WHERE account_id = ? OR handle = ?
    ORDER BY claimed_at DESC, handle
  `)
    .bind(accountId, requestedHandle)
    .all<HandleClaim & { account_id: string }>();
  return results;
}
