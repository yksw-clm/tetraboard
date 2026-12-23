// TODO(TB-172): 切り替えから 180 日で消す。
import { cookieName, readRawCookie, setCookie } from "./cookie";
import { deviceFromUserAgent } from "./device";
import {
  hashSessionToken,
  isSessionToken,
  randomSessionId,
  randomToken,
  type Random,
} from "./session";

export const LEGACY_GUEST_COOKIE = "tetraboard-2026.guest";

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

export async function legacyGuestHash(request: Request): Promise<string | null> {
  const token = readRawCookie(request, LEGACY_GUEST_COOKIE);
  return isSessionToken(token) ? hashSessionToken(token) : null;
}

export async function adoptLegacyGuest(
  db: D1Database,
  request: Request,
  now: number,
  random: Random = crypto,
): Promise<{ request: Request; setCookie: string } | null> {
  const oldHash = await legacyGuestHash(request);
  if (oldHash === null) return null;

  const token = randomToken(random);
  const newHash = await hashSessionToken(token);
  const maxAge = await db
    .prepare(`INSERT INTO sessions (token_hash, account_id, created_at, expires_at, max_age_ms, id, device)
      SELECT ?, account_id, ?, ? + max_age_ms, max_age_ms, ?, ? FROM sessions
      WHERE token_hash = ? AND expires_at > ? RETURNING max_age_ms`)
    .bind(
      newHash,
      now,
      now,
      randomSessionId(random),
      deviceFromUserAgent(request.headers.get("User-Agent")),
      oldHash,
      now,
    )
    .first<number>("max_age_ms");
  if (maxAge === null) return null;

  const headers = new Headers(request.headers);
  const sessionName = cookieName(request, "session");
  const cookies = (headers.get("Cookie") ?? "")
    .split(";")
    .map((part) => part.trimStart())
    .filter((part) => !part.startsWith(sessionName + "="));
  cookies.push(`${sessionName}=${token}`);
  headers.set("Cookie", cookies.join("; "));
  return {
    request: new Request(request, { headers }),
    setCookie: setCookie(request, "session", token, maxAge / 1000),
  };
}
