import type { Account, ProviderId } from "#lib/auth.ts";
import type { Session } from "./session";

export async function getAccount(db: D1Database, session: Session | null): Promise<Account> {
  if (session === null) return { state: "none" };
  const id = session.accountId;
  const { results } = await db
    .prepare("SELECT provider FROM account_identities WHERE account_id = ? ORDER BY provider")
    .bind(id)
    .all<{ provider: ProviderId }>();
  return results.length === 0
    ? { state: "guest", id }
    : { state: "member", id, providers: results.map(({ provider }) => provider) };
}
