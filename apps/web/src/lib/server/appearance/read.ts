import { appearanceFamilies, type Appearance, usableChoice } from "#lib/appearance/catalog.ts";
import { isPremium, premiumUntilSql } from "#lib/server/premium/entitlement.ts";

type AppearanceRow = {
  choices?: unknown;
  premium_until?: number | null;
};

export function appearanceStatement(db: D1Database, accountId: string) {
  return db
    .prepare(`
    SELECT (
      SELECT json_group_object(family, choice)
      FROM appearance_choices WHERE account_id = ?1
    ) AS choices, ${premiumUntilSql("?1")} AS premium_until
  `)
    .bind(accountId);
}

export function readAppearanceRow(row: AppearanceRow | null | undefined, now: number): Appearance {
  let choices: unknown;
  if (typeof row?.choices === "string") {
    try {
      choices = JSON.parse(row.choices);
    } catch {
      choices = undefined;
    }
  }
  const premium = isPremium(row?.premium_until ?? null, now);
  return Object.fromEntries(
    appearanceFamilies.map((family) => {
      const choice =
        choices && typeof choices === "object" && Object.hasOwn(choices, family)
          ? (choices as Record<string, unknown>)[family]
          : undefined;
      return [
        family,
        usableChoice(family, typeof choice === "string" ? choice : undefined, premium),
      ];
    }),
  ) as Appearance;
}

export async function readAppearance(
  db: D1Database,
  accountId: string | null,
): Promise<Appearance> {
  const row =
    accountId === null ? null : await appearanceStatement(db, accountId).first<AppearanceRow>();
  return readAppearanceRow(row, Date.now());
}
