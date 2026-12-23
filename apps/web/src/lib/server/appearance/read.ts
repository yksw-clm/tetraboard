import {
  appearanceFamilies,
  type Appearance,
  type AppearanceAccess,
  usableChoice,
} from "#lib/appearance/catalog.ts";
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
  return choicesFromRow(row, isPremium(row?.premium_until ?? null, now));
}

function choicesFromRow(row: AppearanceRow | null | undefined, premium: boolean): Appearance {
  let choices: unknown;
  if (typeof row?.choices === "string") {
    try {
      choices = JSON.parse(row.choices);
    } catch {
      choices = undefined;
    }
  }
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
): Promise<AppearanceAccess> {
  const row =
    accountId === null ? null : await appearanceStatement(db, accountId).first<AppearanceRow>();
  const premium = isPremium(row?.premium_until ?? null, Date.now());
  return { appearance: choicesFromRow(row, premium), premium, canSave: accountId !== null };
}
