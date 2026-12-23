import type { LoginResult } from "@tetraboard/usage-events";
import type { ProviderId } from "#lib/auth.ts";
import { getAccount } from "../account/account";
import { setCookie } from "../account/cookie";
import {
  hashSessionToken,
  LOGIN_SESSION_MAX_AGE_MS,
  prepareSession,
  type Random,
  type Session,
} from "../account/session";

import { endSessionInBackground, type SessionSockets } from "./end-session";
import { roomReturnTo } from "./flow";

interface LoginInput {
  db: D1Database;
  request: Request;
  session: Session | null;
  token: string | undefined;
  provider: ProviderId;
  subject: string;
  returnTo: string;
  now: number;
  random?: Random;
  sockets?: SessionSockets;
}

export async function completeLogin({
  db,
  request,
  session,
  token,
  provider,
  subject,
  returnTo,
  now,
  random = crypto,
  sockets,
}: LoginInput): Promise<{ location: string; cookies: string[]; result?: LoginResult }> {
  const identity = db
    .prepare("SELECT account_id FROM account_identities WHERE provider = ? AND subject = ?")
    .bind(provider, subject);
  const previousHash = session && token ? await hashSessionToken(token) : null;
  const removePrevious = db
    .prepare("DELETE FROM sessions WHERE token_hash = ? AND account_id = ?")
    .bind(previousHash, session?.accountId ?? null);
  const signedIn = { location: `/login?error=signed_in&provider=${provider}`, cookies: [] };
  let accountId = await identity.first<string>("account_id");

  if (accountId === null) {
    const account = await getAccount(db, session);
    if (account.state === "member") return signedIn;
    const id = session?.accountId ?? random.randomUUID();
    const next = await prepareSession(db, request, id, now, LOGIN_SESSION_MAX_AGE_MS, random);
    try {
      if (account.state === "guest") {
        // セッションの有効の境目（expires_at > 今）は account/session.ts とそろえる（ADR 0063）。
        const [promotion] = await db.batch([
          db
            .prepare(`INSERT INTO account_identities (provider, subject, account_id, created_at)
            SELECT ?, ?, ?, ?
            WHERE NOT EXISTS (SELECT 1 FROM account_identities WHERE account_id = ?)
              AND EXISTS (SELECT 1 FROM sessions WHERE token_hash = ? AND account_id = ? AND expires_at > ?)`)
            .bind(provider, subject, id, now, id, previousHash, id, now),
          // 手段が追加されたときだけ、続けてセッションを作り直す。
          next.onlyAfterChange,
          db
            .prepare(
              "DELETE FROM sessions WHERE token_hash = ? AND account_id = ? AND changes() = 1",
            )
            .bind(previousHash, id),
        ]);
        if (!promotion?.meta.changes) return signedIn;
        if (sockets && previousHash !== null) {
          endSessionInBackground(db, sockets, {
            playerId: id,
            session: previousHash,
            reason: "session_changed",
          });
        }
      } else {
        await db.batch([
          db.prepare("INSERT INTO accounts (id, created_at) VALUES (?, ?)").bind(id, now),
          db
            .prepare(
              "INSERT INTO account_identities (provider, subject, account_id, created_at) VALUES (?, ?, ?, ?)",
            )
            .bind(provider, subject, id, now),
          next.statement,
        ]);
      }
      return {
        location: returnTo,
        cookies: [next.setCookie, setCookie(request, "guest-merge", "", 0)],
        result: account.state === "guest" ? "guest" : "new",
      };
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.includes("account_identities.provider, account_identities.subject")
      ) {
        throw error;
      }
      accountId = await identity.first<string>("account_id");
      if (accountId === null) throw error;
    }
  }

  const next = await prepareSession(db, request, accountId, now, LOGIN_SESSION_MAX_AGE_MS, random);
  const pendingMerge =
    token !== undefined &&
    session?.accountId !== accountId &&
    (await getAccount(db, session)).state === "guest";
  await db.batch(pendingMerge ? [next.statement] : [next.statement, removePrevious]);
  return {
    location: pendingMerge ? mergeLocation(returnTo) : returnTo,
    result: "existing",
    cookies: [
      next.setCookie,
      pendingMerge
        ? setCookie(request, "guest-merge", token, 3600)
        : setCookie(request, "guest-merge", "", 0),
    ],
  };
}

/** 引き継ぎの確かめの画面。ルームから来たときは、確かめのあとにそのルームへ戻す。 */
function mergeLocation(returnTo: string): string {
  const room = roomReturnTo(returnTo);
  return room === null ? "/login/merge" : `/login/merge?${new URLSearchParams({ returnTo: room })}`;
}
