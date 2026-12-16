const DAY_MS = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME_MS = 180 * DAY_MS;

export interface Session {
  accountId: string;
}

interface SessionResult {
  session: Session | null;
  setCookie?: string;
}

function cookieName(request: Request): string {
  return new URL(request.url).protocol === "https:" ? "__Host-session" : "session";
}

function sessionCookie(name: string, token: string, maxAge = SESSION_LIFETIME_MS / 1000): string {
  return `${name}=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${name === "__Host-session" ? "; Secure" : ""}`;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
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
  const name = cookieName(request);
  const prefix = `${name}=`;
  const cookie = request.headers
    .get("Cookie")
    ?.split(";")
    .map((part) => part.trimStart())
    .find((part) => part.startsWith(prefix));
  if (cookie === undefined) return { session: null };

  const invalid = { session: null, setCookie: sessionCookie(name, "", 0) };
  const token = cookie.slice(prefix.length);
  if (!/^[0-9a-f]{64}$/.test(token)) return invalid;

  const hash = await hashSessionToken(token);
  const lookup = db
    .prepare("SELECT account_id, expires_at FROM sessions WHERE token_hash = ?")
    .bind(hash);
  const row = await lookup.first<{ account_id: string; expires_at: number }>();
  if (row === null || row.expires_at <= now) return invalid;

  const session = { accountId: row.account_id };
  const expiresAt = now + SESSION_LIFETIME_MS;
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
    const current = await lookup.first<{ account_id: string; expires_at: number }>();
    if (current === null || current.expires_at <= now || current.account_id !== session.accountId) {
      return invalid;
    }
  }
  return { session, setCookie: sessionCookie(name, token) };
}

export async function createGuest(
  db: D1Database,
  request: Request,
  now: number,
  random: Pick<Crypto, "randomUUID" | "getRandomValues"> = crypto,
): Promise<{ accountId: string; setCookie: string }> {
  const accountId = random.randomUUID();
  const token = hex(random.getRandomValues(new Uint8Array(32)));
  const hash = await hashSessionToken(token);
  await db.batch([
    db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(accountId, now),
    db
      .prepare(
        "INSERT INTO sessions (token_hash, account_id, created_at, expires_at) VALUES (?, ?, ?, ?)",
      )
      .bind(hash, accountId, now, now + SESSION_LIFETIME_MS),
  ]);
  return { accountId, setCookie: sessionCookie(cookieName(request), token) };
}
