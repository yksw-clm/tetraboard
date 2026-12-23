import { activeSuspensionSql } from "@tetraboard/realtime-api";
import type { Session } from "../account/session";
import { boardIsClosed } from "./settings";

export const boardHasIdentity = "EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1)";
export const boardIsBanned = (now: string) => `EXISTS (SELECT 1 FROM board_posting_bans
  WHERE account_id = ?1 AND ${activeSuspensionSql("ends_at", now)})`;

export async function boardPostingState(
  db: D1Database,
  session: Session | null,
  now: number,
): Promise<
  | "unauthenticated"
  | "login_required"
  | "account_suspended"
  | "board_banned"
  | "board_closed"
  | "open"
> {
  if (!session) return "unauthenticated";
  const state = await db
    .prepare(
      `SELECT ${boardHasIdentity} AS member, ${boardIsBanned("?2")} AS banned, ${boardIsClosed} AS closed`,
    )
    .bind(session.accountId, now)
    .first<{ member: number; banned: number; closed: number }>();
  if (!state?.member) return "login_required";
  if (session.suspension) return "account_suspended";
  if (state.banned) return "board_banned";
  if (state.closed) return "board_closed";
  return "open";
}
