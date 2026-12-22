import type { PremiumPlan } from "#lib/premium/renewal-date.ts";
import { PREMIUM_GRACE_MS } from "./entitlement";

export type PremiumSummary =
  | { kind: "active"; plan: PremiumPlan; renewsAt: number }
  | { kind: "canceling"; plan: PremiumPlan; endsAt: number }
  | { kind: "past_due"; plan: PremiumPlan; fixBy: number }
  | { kind: "unpaid"; plan: PremiumPlan }
  | { kind: "ended"; endedAt: number | null };

type SubscriptionRow = {
  status: string | null;
  plan: PremiumPlan;
  current_period_start: number;
  current_period_end: number | null;
  cancel_at_period_end: number;
};

// 猶予が過ぎても、Stripe が past_due の間は支払いを確かめられるようにする。
export async function readPremiumSummary(
  db: D1Database,
  accountId: string,
  _now: number,
): Promise<PremiumSummary | null> {
  const row = await db
    .prepare(`
    SELECT s.status, s.plan, s.current_period_start, s.current_period_end, s.cancel_at_period_end
    FROM premium_customers c
    LEFT JOIN premium_subscriptions s ON s.account_id = c.account_id
    WHERE c.account_id = ?
    ORDER BY CASE
      WHEN s.status IN ('active', 'trialing') THEN 0
      WHEN s.status = 'past_due' THEN 1
      WHEN s.status IN ('unpaid', 'paused') THEN 2
      ELSE 3
    END, s.current_period_end DESC, s.subscription_id
    LIMIT 1
  `)
    .bind(accountId)
    .first<SubscriptionRow>();
  if (row === null) return null;
  const { status, plan, current_period_end: end } = row;
  if ((status === "active" || status === "trialing") && end !== null) {
    return row.cancel_at_period_end
      ? { kind: "canceling", plan, endsAt: end }
      : { kind: "active", plan, renewsAt: end };
  }
  if (status === "past_due") {
    return { kind: "past_due", plan, fixBy: row.current_period_start + PREMIUM_GRACE_MS };
  }
  if (status === "unpaid" || status === "paused") return { kind: "unpaid", plan };
  return { kind: "ended", endedAt: end };
}
