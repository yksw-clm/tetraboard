import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import type { Account, ProviderId } from "#lib/auth.ts";
import { ownProfile, type ProfileRow } from "#lib/server/profile/players.ts";
import { isPremium, premiumUntilSql } from "../premium/entitlement";
import type { Session } from "./session";

export async function getAccount(db: D1Database, session: Session | null): Promise<Account> {
  return (await getAccountWithPremium(db, session)).account;
}

export async function getAccountWithPremium(
  db: D1Database,
  session: Session | null,
  now = Date.now(),
): Promise<{ account: Account; premiumUntil: number | null; paymentIssue: boolean }> {
  if (session === null)
    return { account: { state: "none" }, premiumUntil: null, paymentIssue: false };
  const id = session.accountId;
  const { results } = await db
    .prepare(
      `
    SELECT i.provider, p.display_name, image.id AS avatar_image, p.avatar_preset, p.handle,
      ${premiumUntilSql("a.id")} AS premium_until,
      EXISTS (SELECT 1 FROM premium_subscriptions s
        WHERE s.account_id = a.id AND s.status IN ('past_due', 'unpaid', 'paused')) AS payment_issue
    FROM accounts a
    LEFT JOIN account_identities i ON i.account_id = a.id
    LEFT JOIN profiles p ON p.account_id = a.id
      ${activeAvatarJoin()}
    WHERE a.id = ? ORDER BY i.provider
  `,
    )
    .bind(id)
    .all<
      ProfileRow & {
        provider: ProviderId | null;
        premium_until: number | null;
        payment_issue: number;
      }
    >();
  const providers = results.flatMap(({ provider }) => (provider === null ? [] : [provider]));
  const profile = ownProfile(id, providers.length > 0, results[0]);
  const premiumUntil = results[0]?.premium_until ?? null;
  const premium = isPremium(premiumUntil, now) ? { premium: true as const } : {};
  return {
    account:
      providers.length === 0
        ? { state: "guest", id, profile, ...premium }
        : { state: "member", id, providers, profile, ...premium },
    premiumUntil,
    paymentIssue: results[0]?.payment_issue === 1,
  };
}
