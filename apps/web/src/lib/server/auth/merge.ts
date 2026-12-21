import { readCookie, setCookie } from "../account/cookie";
import { hashSessionToken, isSessionToken, type Session } from "../account/session";

async function candidateHash(request: Request) {
  const token = readCookie(request, "guest-merge");
  return isSessionToken(token) ? hashSessionToken(token) : null;
}

async function mergeCandidate(
  db: D1Database,
  request: Request,
  session: Session | null,
  now: number,
) {
  const token = readCookie(request, "session");
  if (!session || !isSessionToken(token)) return null;
  const guestHash = await candidateHash(request);
  if (!guestHash) return null;
  const memberHash = await hashSessionToken(token);
  const targetId = session.accountId;
  // セッションの有効の境目（expires_at > 今）は account/session.ts とそろえる（ADR 0063）。
  const sourceId = await db
    .prepare(`
    SELECT guest.account_id FROM sessions AS guest, sessions AS member
    WHERE guest.token_hash = ? AND guest.expires_at > ?
      AND member.token_hash = ? AND member.account_id = ? AND member.expires_at > ?
      AND guest.account_id <> member.account_id
      AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = guest.account_id)
      AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = member.account_id)
  `)
    .bind(guestHash, now, memberHash, targetId, now)
    .first<string>("account_id");
  return sourceId === null ? null : { sourceId, targetId, guestHash, memberHash };
}

export async function canMerge(
  db: D1Database,
  request: Request,
  session: Session | null,
  now: number,
) {
  return (await mergeCandidate(db, request, session, now)) !== null;
}

export async function mergeGuest(
  db: D1Database,
  request: Request,
  session: Session | null,
  now: number,
) {
  const candidate = await mergeCandidate(db, request, session, now);
  const headers = mergeHeaders(request);
  if (!candidate) return new Response(null, { status: 409, headers });

  const { sourceId, targetId, guestHash, memberHash } = candidate;
  // 有効の境目は mergeCandidate と同じ（expires_at > 今）。
  const [insert] = await db.batch([
    db
      .prepare(`INSERT INTO account_merges (source_account_id, target_account_id, merged_at)
      SELECT ?, ?, ?
      WHERE NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?)
        AND EXISTS (SELECT 1 FROM accounts WHERE id = ?)
        AND NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = ?)
        AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND account_id = ? AND expires_at > ?)
        AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND account_id = ? AND expires_at > ?)
        AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?)`)
      .bind(
        sourceId,
        targetId,
        now,
        sourceId,
        sourceId,
        sourceId,
        guestHash,
        sourceId,
        now,
        memberHash,
        targetId,
        now,
        targetId,
      ),
    db
      .prepare(`DELETE FROM accounts WHERE id = ? AND changes() = 1
      AND EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = ?)`)
      .bind(sourceId, sourceId),
  ]);
  return new Response(null, { status: insert?.meta.changes ? 204 : 409, headers });
}

export async function discardGuest(db: D1Database, request: Request) {
  const hash = await candidateHash(request);
  if (hash !== null) {
    await db
      .prepare(`DELETE FROM sessions WHERE token_hash = ?
      AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = sessions.account_id)`)
      .bind(hash)
      .run();
  }
  return new Response(null, { status: 204, headers: mergeHeaders(request) });
}

function mergeHeaders(request: Request) {
  return { "Cache-Control": "no-store", "Set-Cookie": setCookie(request, "guest-merge", "", 0) };
}
