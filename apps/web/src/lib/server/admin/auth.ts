import type { Session } from "../account/session";

export function adminAccountIds(raw: string | undefined): Set<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

export async function isAdmin(
  db: D1Database,
  ids: ReadonlySet<string>,
  session: Session | null,
): Promise<boolean> {
  if (!session || !ids.has(session.accountId)) return false;
  return (
    (await db
      .prepare("SELECT 1 FROM account_identities WHERE account_id = ? LIMIT 1")
      .bind(session.accountId)
      .first()) !== null
  );
}
