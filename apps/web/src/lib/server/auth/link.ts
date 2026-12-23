import { activeSuspensionSql } from "@tetraboard/realtime-api";
import type { ProviderId } from "#lib/auth.ts";
import { readCookie } from "../account/cookie";
import { isSessionToken, type Session } from "../account/session";
import { authRedirect, beginAuthorization, redirectUri } from "./flow";
import type { LoginProvider } from "./providers";

export function beginLink(request: Request, provider: LoginProvider, session: Session) {
  return beginAuthorization(request, provider, "link", session.tokenHash);
}

export function readLink(request: Request, provider: string) {
  const parts = readCookie(request, "link")?.split(".");
  if (parts?.length !== 4) return null;
  const [id, state, codeVerifier, sessionTokenHash] = parts;
  if (
    id !== provider ||
    !isSessionToken(state) ||
    !isSessionToken(codeVerifier) ||
    !isSessionToken(sessionTokenHash)
  )
    return null;
  return { state, codeVerifier, sessionTokenHash, redirectUri: redirectUri(request, id) };
}

type LinkResult =
  | "linked"
  | "in_use"
  | "duplicate"
  | "expired"
  | "cancelled"
  | "rate_limited"
  | "failed";

export function linkRedirect(provider: ProviderId, result: LinkResult, cookies: string[] = []) {
  return authRedirect(`/settings/account?link=${result}&provider=${provider}`, cookies);
}

export async function completeLink(
  db: D1Database,
  session: Session,
  provider: ProviderId,
  subject: string,
  now: number,
): Promise<LinkResult> {
  const { accountId, tokenHash } = session;
  const [, owner, existing] = await db.batch<{ account_id?: string; subject?: string }>([
    db
      .prepare(`INSERT INTO account_identities (provider, subject, account_id, created_at)
      SELECT ?1, ?2, ?3, ?4
      WHERE EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?5 AND account_id = ?3 AND expires_at > ?4)
        AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?3)
      ON CONFLICT DO NOTHING`)
      .bind(provider, subject, accountId, now, tokenHash),
    db
      .prepare("SELECT account_id FROM account_identities WHERE provider = ? AND subject = ?")
      .bind(provider, subject),
    db
      .prepare("SELECT subject FROM account_identities WHERE account_id = ? AND provider = ?")
      .bind(accountId, provider),
  ]);
  const ownerId = owner?.results[0]?.account_id;
  if (ownerId === accountId) return "linked";
  if (ownerId !== undefined) return "in_use";
  const existingSubject = existing?.results[0]?.subject;
  return existingSubject !== undefined && existingSubject !== subject ? "duplicate" : "expired";
}

const validSession =
  "EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?3 AND account_id = ?1 AND expires_at > ?4)";
const suspended = `EXISTS (SELECT 1 FROM account_suspensions WHERE account_id = ?1 AND ${activeSuspensionSql("ends_at", "?4")})`;

export async function unlinkLoginMethod(
  db: D1Database,
  session: Session,
  provider: ProviderId,
  now: number,
) {
  const args = [session.accountId, provider, session.tokenHash, now];
  const [deleted, reason] = await db.batch<{
    code: "unauthorized" | "login_required" | "account_suspended" | "not_found" | "last_method";
  }>([
    db
      .prepare(`DELETE FROM account_identities
      WHERE account_id = ?1 AND provider = ?2
        AND (SELECT COUNT(*) FROM account_identities WHERE account_id = ?1) > 1
        AND ${validSession}
        AND NOT ${suspended}`)
      .bind(...args),
    db
      .prepare(`SELECT CASE
      WHEN NOT ${validSession} THEN 'unauthorized'
      WHEN NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1) THEN 'login_required'
      WHEN ${suspended} THEN 'account_suspended'
      WHEN NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1 AND provider = ?2) THEN 'not_found'
      ELSE 'last_method'
      END AS code WHERE changes() = 0`)
      .bind(...args),
  ]);
  if (deleted?.meta.changes) return null;
  return reason?.results[0]?.code ?? "not_found";
}
