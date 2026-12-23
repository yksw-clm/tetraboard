// ADR 0028 の決定 7。切り替えから 180 日で消す。
import { cookieName, readRawCookie, setCookie } from "./cookie";
import { hashSessionToken, isSessionToken, randomToken, type Random } from "./session";

export const LEGACY_GUEST_COOKIE = "tetraboard-2026.guest";

// ページと API や複数のタブから同時に来ても、ゲストを見失って作り直さないようにする。
// 猶予内の要求は、それぞれ新しいトークンで同じアカウントのセッションを作る。
export const LEGACY_SESSION_HANDOFF_MS = 60_000;

export function parseRollbackWindowEnd(value: unknown): number | null {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(Z|[+-]\d{2}:\d{2})$/.test(value)
  ) {
    return null;
  }
  const end = Date.parse(value);
  return Number.isNaN(end) ? null : end;
}

export function legacyGuestCookieDeletion(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${LEGACY_GUEST_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export async function adoptLegacyGuest(
  db: D1Database,
  request: Request,
  now: number,
  random: Random = crypto,
): Promise<{ request: Request; setCookie: string } | null> {
  const oldToken = readRawCookie(request, LEGACY_GUEST_COOKIE);
  if (!isSessionToken(oldToken)) return null;

  const oldHash = await hashSessionToken(oldToken);
  const token = randomToken(random);
  const newHash = await hashSessionToken(token);
  const [, , inserted] = await db.batch<{ max_age_ms: number }>([
    db.prepare("DELETE FROM sessions WHERE token_hash = ? AND expires_at <= ?").bind(oldHash, now),
    db
      .prepare(
        "UPDATE sessions SET expires_at = MIN(expires_at, ?) WHERE token_hash = ? AND expires_at > ?",
      )
      .bind(now + LEGACY_SESSION_HANDOFF_MS, oldHash, now),
    db
      .prepare(
        `INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms)
      SELECT ?, account_id, ?, ? + max_age_ms, max_age_ms FROM sessions
      WHERE token_hash = ? AND changes() = 1 RETURNING max_age_ms`,
      )
      .bind(newHash, now, now, oldHash),
  ]);
  if (inserted.results.length !== 1) return null;

  const headers = new Headers(request.headers);
  headers.set("Cookie", `${headers.get("Cookie")}; ${cookieName(request, "session")}=${token}`);
  return {
    request: new Request(request, { headers }),
    setCookie: setCookie(request, "session", token, inserted.results[0]!.max_age_ms / 1000),
  };
}
