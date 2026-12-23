import { activeSuspensionSql } from "@tetraboard/realtime-api";
import type { Suspension, SuspensionReason } from "#lib/suspension/options.ts";
import { readCookie, setCookie } from "./cookie";
import { deviceFromUserAgent } from "./device";

const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME_MS = 180 * DAY_MS;
export const LOGIN_SESSION_MAX_AGE_MS = 30 * DAY_MS;

export interface Session {
  accountId: string;
  tokenHash: string;
  suspension: Suspension | null;
}

interface SessionResult {
  session: Session | null;
  setCookie?: string;
}

export type Random = Pick<Crypto, "randomUUID" | "getRandomValues">;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function randomToken(random: Pick<Crypto, "getRandomValues"> = crypto): string {
  return hex(random.getRandomValues(new Uint8Array(32)));
}

export function randomSessionId(random: Pick<Crypto, "getRandomValues">): string {
  return hex(random.getRandomValues(new Uint8Array(16)));
}

export function isSessionToken(token: string | undefined): token is string {
  return token !== undefined && /^[0-9a-f]{64}$/.test(token);
}

export async function hashSessionToken(token: string): Promise<string> {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token))),
  );
}

export async function resolveSession(
  db: D1Database,
  request: Request,
  now: number,
): Promise<SessionResult> {
  const token = readCookie(request, "session");
  if (token === undefined) return { session: null };

  const invalid = { session: null, setCookie: setCookie(request, "session", "", 0) };
  if (!isSessionToken(token)) return invalid;

  const hash = await hashSessionToken(token);
  const lookup = db
    .prepare(`SELECT s.account_id, s.expires_at, s.max_age_ms, suspension.reason, suspension.ends_at
      FROM sessions s LEFT JOIN account_suspensions suspension
        ON suspension.account_id = s.account_id AND ${activeSuspensionSql("suspension.ends_at", "?")}
      WHERE s.token_hash = ?`)
    .bind(now, hash);
  type SessionRow = {
    account_id: string;
    expires_at: number;
    max_age_ms: number;
    reason: SuspensionReason | null;
    ends_at: number | null;
  };
  const suspension = (row: SessionRow): Suspension | null =>
    row.reason ? { reason: row.reason, endsAt: row.ends_at } : null;
  const row = await lookup.first<SessionRow>();
  // 有効なのは expires_at が今より後の行だけ。この境目は auth/login.ts、auth/merge.ts と、
  // 期限切れの行を消す apps/realtime/src/session-cleanup.ts（expires_at <= 今。ゲストの行は 30 日後）でもそろえる（ADR 0063、0157）。
  if (row === null || row.expires_at <= now) return invalid;

  const session: Session = {
    accountId: row.account_id,
    tokenHash: hash,
    suspension: suspension(row),
  };
  const expiresAt = now + row.max_age_ms;
  const renewalThreshold = expiresAt - DAY_MS;
  if (row.expires_at >= renewalThreshold) return { session };

  // 同時に使われても、先に延長された期限をもう一度書かない。
  const result = await db
    .prepare(
      "UPDATE sessions SET expires_at = ? WHERE token_hash = ? AND expires_at > ? AND expires_at < ?",
    )
    .bind(expiresAt, hash, now, renewalThreshold)
    .run();
  if (result.meta.changes === 0) {
    const current = await lookup.first<SessionRow>();
    if (current === null || current.expires_at <= now || current.account_id !== session.accountId) {
      return invalid;
    }
    session.suspension = suspension(current);
  }
  return { session, setCookie: setCookie(request, "session", token, row.max_age_ms / 1000) };
}

export async function prepareSession(
  db: D1Database,
  request: Request,
  accountId: string,
  now: number,
  maxAge: number,
  random: Random,
) {
  const token = randomToken(random);
  const hash = await hashSessionToken(token);
  const insert =
    "INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device)";
  const values = [
    hash,
    accountId,
    now,
    now + maxAge,
    maxAge,
    randomSessionId(random),
    deviceFromUserAgent(request.headers.get("User-Agent")),
  ];
  return {
    statement: db.prepare(insert + " VALUES (?, ?, ?, ?, ?, ?, ?)").bind(...values),
    onlyAfterChange: db
      .prepare(insert + " SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1")
      .bind(...values),
    setCookie: setCookie(request, "session", token, maxAge / 1000),
  };
}

export async function createGuest(
  db: D1Database,
  request: Request,
  now: number,
  random: Random = crypto,
): Promise<{ accountId: string; setCookie: string }> {
  const accountId = random.randomUUID();
  const session = await prepareSession(db, request, accountId, now, SESSION_LIFETIME_MS, random);
  await db.batch([
    db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, now),
    session.statement,
  ]);
  return { accountId, setCookie: session.setCookie };
}
