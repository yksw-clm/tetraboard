export const PREMIUM_GRACE_MS = 7 * 24 * 60 * 60 * 1000;

// 特典を出す画面では、すでに流している問い合わせや batch にこの式を足す。
export function premiumUntilSql(accountExpr: string): string {
  return `(SELECT MAX(CASE
    WHEN status IN ('active', 'trialing') THEN current_period_end +
      CASE WHEN cancel_at_period_end = 1 THEN 0 ELSE ${PREMIUM_GRACE_MS} END
    WHEN status = 'past_due' THEN current_period_start + ${PREMIUM_GRACE_MS}
    ELSE NULL
  END) FROM premium_subscriptions WHERE account_id = ${accountExpr})`;
}

export function readPremiumUntil(db: D1Database, accountId: string): Promise<number | null> {
  return db
    .prepare(`SELECT ${premiumUntilSql("?1")} AS premium_until`)
    .bind(accountId)
    .first<number>("premium_until");
}

export function isPremium(until: number | null, now: number): boolean {
  return until !== null && now < until;
}

// 資格の期限には猶予が含まれるため、更新日は契約の期間から読む。
export function readNextPremiumRenewal(db: D1Database, accountId: string): Promise<number | null> {
  return db
    .prepare(
      `SELECT MAX(current_period_end) AS renewal FROM premium_subscriptions
     WHERE account_id = ? AND status IN ('active', 'trialing') AND cancel_at_period_end = 0`,
    )
    .bind(accountId)
    .first<number>("renewal");
}
