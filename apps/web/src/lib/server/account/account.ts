import { activeAvatarJoin } from "#lib/server/images/avatars.ts";
import type { Account, ProviderId } from "#lib/auth.ts";
import { ownProfile, type ProfileRow } from "#lib/server/profile/players.ts";
import type { Session } from "./session";

export async function getAccount(db: D1Database, session: Session | null): Promise<Account> {
  if (session === null) return { state: "none" };
  const id = session.accountId;
  const { results } = await db
    .prepare(`
    SELECT i.provider, p.display_name, image.id AS avatar_image, p.avatar_preset, p.handle
    FROM accounts a
    LEFT JOIN account_identities i ON i.account_id = a.id
    LEFT JOIN profiles p ON p.account_id = a.id
      ${activeAvatarJoin()}
    WHERE a.id = ? ORDER BY i.provider
  `)
    .bind(id)
    .all<ProfileRow & { provider: ProviderId | null }>();
  const providers = results.flatMap(({ provider }) => (provider === null ? [] : [provider]));
  const profile = ownProfile(id, providers.length > 0, results[0]);
  return providers.length === 0
    ? { state: "guest", id, profile }
    : { state: "member", id, providers, profile };
}
