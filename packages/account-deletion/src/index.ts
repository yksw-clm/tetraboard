import { refreshBoardTopics, refreshReplyNotifications } from "./board.ts";

export { refreshBoardTopics, refreshReplyNotifications } from "./board.ts";
export { removableGuest, restoredGuest } from "./guest-cleanup.ts";

export const accountIds = `
  SELECT ?1 AS account_id UNION ALL
  SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
`;

export const hasSeat = `
  EXISTS (SELECT 1 FROM open_room_seats WHERE account_id IN (${accountIds}))
  OR EXISTS (SELECT 1 FROM rated_entries WHERE account_id IN (${accountIds}))
  OR EXISTS (SELECT 1 FROM playing_seats WHERE account_id IN (${accountIds}))
`;

export const hasSession = `
  EXISTS (SELECT 1 FROM sessions WHERE account_id = ?1 AND expires_at > ?2 AND token_hash = ?3)
`;

const notDeleted = "NOT EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1)";

export function deletionSql({
  replay = false,
  avatarImages = true,
  coverImages = true,
  boardPosts = true,
  notifications = true,
} = {}): string[] {
  // 退会ではセッションも照合し、同じミリ秒の再送で前の印を使わない。
  // やり直しでは印を最後に入れ、印がある人には何もしない。
  const deleting = replay
    ? notDeleted
    : `EXISTS (SELECT 1 FROM deleted_accounts WHERE account_id = ?1 AND deleted_at = ?2)
       AND ${hasSession}`;
  const mark = `
    INSERT INTO deleted_accounts (account_id, deleted_at)
    SELECT ?1, ?2 WHERE ${notDeleted}
    ${replay ? "" : `AND ${hasSession} AND NOT (${hasSeat})`}
  `;
  // handle_history は退会後も @ID の予約を残す（ADR 0081）。
  const deletedPosts = `deleted_by = 'account_deleted' AND deleted_at = ?2
    AND author_account_id IN (${accountIds}) AND ${deleting}`;
  const cleanup = [
    `
      INSERT INTO deleted_accounts (account_id, deleted_at)
      SELECT source_account_id, ?2 FROM account_merges
      WHERE target_account_id = ?1 AND ${deleting}
        ${replay ? "AND source_account_id NOT IN (SELECT account_id FROM deleted_accounts)" : ""}
    `,
    ...[...(avatarImages ? ["avatar_images"] : []), ...(coverImages ? ["cover_images"] : [])].map(
      (table) => `UPDATE ${table} SET state = 'retired', retired_at = ?2
      WHERE account_id IN (${accountIds}) AND state <> 'retired' AND ${deleting}`,
    ),
    `DELETE FROM feedback WHERE account_id IN (${accountIds}) AND ${deleting}`,
    `UPDATE reports SET note = NULL WHERE reporter_id IN (${accountIds}) AND ${deleting}`,
    ...(boardPosts
      ? [
          `UPDATE board_posts SET body = '', deleted_at = ?2, deleted_by = 'account_deleted'
        WHERE deleted_at IS NULL AND author_account_id IN (${accountIds}) AND ${deleting}`,
          refreshBoardTopics(deletedPosts),
          ...(notifications ? refreshReplyNotifications(deletedPosts) : []),
        ]
      : []),

    `
      DELETE FROM accounts WHERE id IN (
        SELECT source_account_id FROM account_merges WHERE target_account_id = ?1
      ) AND ${deleting}
    `,
    `DELETE FROM account_merges WHERE target_account_id = ?1 AND ${deleting}`,
    `DELETE FROM accounts WHERE id = ?1 AND ${deleting}`,
  ];
  return replay ? [...cleanup, mark] : [mark, ...cleanup];
}
