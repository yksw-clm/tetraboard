import { mergeTallyStatements } from "@tetraboard/match-tallies";
import { activeSuspensionSql } from "@tetraboard/realtime-api";
import { readCookie, setCookie } from "../account/cookie";
import { legacyGuestHash } from "../account/legacy-guest";
import { hashSessionToken, isSessionToken, type Session } from "../account/session";
import { endSessionInBackground, type SessionSockets } from "./end-session";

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
  const eligible = `
    NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?1)
    AND EXISTS (SELECT 1 FROM accounts WHERE id = ?1)
    AND NOT EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = ?1)
    AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?4 AND account_id = ?1 AND expires_at > ?3)
    AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ?5 AND account_id = ?2 AND expires_at > ?3)
    AND EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?2)
  `;
  const args = [sourceId, targetId, now, guestHash, memberHash] as const;
  // 同じ batch 内で同じ条件を使う。削除の changes() は直前の統合記録の追加だけを数える。
  const results = await db.batch([
    db
      .prepare(`INSERT INTO account_favorite_games (account_id, game_id, created_at)
        SELECT ?2, game_id, created_at FROM account_favorite_games
        WHERE account_id = ?1 AND ${eligible}
        ON CONFLICT (account_id, game_id) DO NOTHING`)
      .bind(...args),
    db
      .prepare(`INSERT INTO appearance_choices (account_id, family, choice, updated_at)
        SELECT ?2, family, choice, updated_at FROM appearance_choices
        WHERE account_id = ?1 AND ${eligible}
        ON CONFLICT (account_id, family) DO NOTHING`)
      .bind(...args),
    db
      .prepare(`INSERT INTO account_suspensions (account_id, reason, starts_at, ends_at, admin_id)
        SELECT ?2, reason, starts_at, ends_at, admin_id FROM account_suspensions
        WHERE account_id = ?1 AND ${activeSuspensionSql("ends_at", "?3")} AND ${eligible}
        ON CONFLICT (account_id) DO UPDATE SET reason = excluded.reason,
          starts_at = excluded.starts_at, ends_at = excluded.ends_at, admin_id = excluded.admin_id
        WHERE account_suspensions.ends_at IS NOT NULL
          AND (excluded.ends_at IS NULL OR excluded.ends_at > account_suspensions.ends_at)`)
      .bind(...args),
    ...mergeTallyStatements(eligible).map((sql) => db.prepare(sql).bind(...args)),
    db
      .prepare(`INSERT INTO notifications (account_id, kind, created_at, tournament_id, rank, tied, units, games, entrants)
        SELECT ?2, kind, created_at, tournament_id, rank, tied, units, games, entrants FROM notifications
        WHERE account_id = ?1 AND kind = 'tournament' AND ${eligible}
          AND COALESCE((SELECT tournaments FROM notification_state WHERE account_id = ?2), 1) = 1
        ON CONFLICT DO NOTHING`)
      .bind(...args),
    db
      .prepare(`INSERT INTO account_merges (source_account_id, target_account_id, merged_at)
        SELECT ?1, ?2, ?3 WHERE ${eligible}`)
      .bind(...args),
    db
      .prepare(`DELETE FROM accounts WHERE id = ? AND changes() = 1
      AND EXISTS (SELECT 1 FROM account_merges WHERE source_account_id = ?)`)
      .bind(sourceId, sourceId),
  ]);
  const merge = results.at(-2);
  return new Response(null, { status: merge?.meta.changes ? 204 : 409, headers });
}

export async function discardGuest(
  db: D1Database,
  request: Request,
  now: number,
  sockets?: SessionSockets,
) {
  const hash = await candidateHash(request);
  if (hash !== null) {
    // 行は消さず、期限を今にする。期限切れのゲストの行は、ルームの対局が保存されるまで
    // 待つためにしばらく残り、そのあいだゲストの片付けの対象にならない（ADR 0157 決定 6）。
    // 有効の境目（expires_at > 今）は account/session.ts とそろえる（ADR 0063）。
    const candidate = `token_hash = ?1 AND expires_at > ?2
      AND NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = sessions.account_id)`;
    const expireGuest = db
      .prepare(`UPDATE sessions SET expires_at = ?2 WHERE ${candidate} RETURNING account_id`)
      .bind(hash, now);
    const legacyHash = await legacyGuestHash(request);
    let guest: string | null;
    if (legacyHash !== null && legacyHash !== hash) {
      const [, expired] = await db.batch<{ account_id: string }>([
        db
          .prepare(`UPDATE sessions SET expires_at = ?2 WHERE token_hash = ?3 AND expires_at > ?2
            AND account_id = (SELECT account_id FROM sessions WHERE ${candidate})`)
          .bind(hash, now, legacyHash),
        expireGuest,
      ]);
      guest = expired.results[0]?.account_id ?? null;
    } else {
      guest = await expireGuest.first<string>("account_id");
    }
    // ログアウトと同じく、そのセッションで開いていたルームと待ち行列の接続を閉じる。
    if (guest !== null && sockets) {
      endSessionInBackground(db, sockets, { playerId: guest, session: hash });
    }
  }
  return new Response(null, { status: 204, headers: mergeHeaders(request) });
}

function mergeHeaders(request: Request) {
  return { "Cache-Control": "no-store", "Set-Cookie": setCookie(request, "guest-merge", "", 0) };
}
