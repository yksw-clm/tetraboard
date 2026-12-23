import type { SessionDevice } from "#lib/settings/devices.ts";
import { endSessionInBackground, type SessionSockets } from "../auth/end-session";
import type { Session } from "./session";

export async function readSessionDevices(
  db: D1Database,
  { accountId, tokenHash }: Session,
  now: number,
): Promise<{ devices: SessionDevice[]; deviceTotal: number }> {
  // 期限は 1 日に 1 回まで延ばすので、最終使用時刻は 1 日の粒度。
  const { results } = await db
    .prepare(`SELECT id, device, expires_at - max_age_ms AS lastUsedAt,
                    created_at AS createdAt, token_hash = ?2 AS current, COUNT(*) OVER () AS total
      FROM sessions WHERE account_id = ?1 AND expires_at > ?3
      ORDER BY current DESC, lastUsedAt DESC, createdAt DESC, id LIMIT 10`)
    .bind(accountId, tokenHash, now)
    .all<Omit<SessionDevice, "current"> & { current: number; total: number }>();
  return {
    devices: results.map(({ id, device, lastUsedAt, createdAt, current }) => ({
      id,
      device,
      lastUsedAt,
      createdAt,
      current: current === 1,
    })),
    deviceTotal: results[0]?.total ?? 0,
  };
}

const statuses = {
  unauthorized: 401,
  login_required: 403,
  current_session: 400,
  not_found: 404,
};

const headers = { "Cache-Control": "no-store" };

function failure(code: keyof typeof statuses): Response {
  return Response.json({ error: { code } }, { status: statuses[code], headers });
}

const member = `EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1)`;
const current = "token_hash = ?2 AND account_id = ?1 AND expires_at > ?3";

export async function endOtherSessions(
  db: D1Database,
  session: Session | null,
  now: number,
  sockets: SessionSockets,
  id?: string,
): Promise<Response> {
  if (!session) return failure("unauthorized");
  const { accountId, tokenHash } = session;
  const single = id !== undefined;
  const { results } = await db
    .prepare(`DELETE FROM sessions
      WHERE account_id = ?1 AND token_hash != ?2 AND expires_at > ?3
        ${single ? "AND id = ?4" : ""}
        AND EXISTS (SELECT 1 FROM sessions WHERE ${current})
        AND ${member}
      RETURNING token_hash`)
    .bind(accountId, tokenHash, now, ...(single ? [id] : []))
    .all<{ token_hash: string }>();

  const removed = results[0];
  if (removed) {
    endSessionInBackground(
      db,
      sockets,
      single
        ? { playerId: accountId, session: removed.token_hash }
        : { playerId: accountId, exceptSession: tokenHash },
    );
  } else {
    const active = await db
      .prepare(`SELECT id, ${member} AS member FROM sessions WHERE ${current}`)
      .bind(accountId, tokenHash, now)
      .first<{ id: string; member: number }>();
    if (!active) return failure("unauthorized");
    if (!active.member) return failure("login_required");
    if (single) return failure(active.id === id ? "current_session" : "not_found");
  }
  return Response.json({ ended: results.length }, { headers });
}
