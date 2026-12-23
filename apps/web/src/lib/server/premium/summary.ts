import type { PremiumPlan } from "#lib/premium/plans.ts";
import { PREMIUM_GRACE_MS } from "./entitlement";
import type { ScheduledPlan } from "./subscription";

export type PremiumSummary =
  | {
      kind: "active";
      plan: PremiumPlan;
      renewsAt: number;
      scheduledPlan: ScheduledPlan;
      trialing: boolean;
    }
  | { kind: "canceling"; plan: PremiumPlan; endsAt: number }
  | { kind: "past_due"; plan: PremiumPlan; fixBy: number }
  | { kind: "unpaid"; plan: PremiumPlan; pastDue?: true }
  | { kind: "ended"; endedAt: number };

type SubscriptionRow = {
  status: string;
  plan: PremiumPlan;
  current_period_start: number;
  current_period_end: number;
  cancel_at_period_end: number;
  scheduled_plan: ScheduledPlan;
  ended_at: number | null;
};

export async function readPremiumSummary(
  db: D1Database,
  accountId: string,
  now: number,
): Promise<PremiumSummary | null> {
  const row = await db
    .prepare(`
    SELECT status, plan, current_period_start, current_period_end, cancel_at_period_end, scheduled_plan, ended_at
    FROM premium_subscriptions
    WHERE account_id = ? AND status IN ('active', 'trialing', 'past_due', 'unpaid', 'paused', 'canceled')
    ORDER BY CASE
      WHEN status IN ('active', 'trialing') THEN 0
      WHEN status = 'past_due' THEN 1
      WHEN status IN ('unpaid', 'paused') THEN 2
      ELSE 3
    END, COALESCE(ended_at, current_period_end) DESC, subscription_id
    LIMIT 1
  `)
    .bind(accountId)
    .first<SubscriptionRow>();
  if (row === null) return null;
  const { status, plan, current_period_end: end } = row;
  if (status === "active" || status === "trialing") {
    return row.cancel_at_period_end
      ? { kind: "canceling", plan, endsAt: end }
      : {
          kind: "active",
          plan,
          renewsAt: end,
          scheduledPlan: row.scheduled_plan,
          trialing: status === "trialing",
        };
  }
  if (status === "past_due") {
    const fixBy = row.current_period_start + PREMIUM_GRACE_MS;
    return now < fixBy
      ? { kind: "past_due", plan, fixBy }
      : { kind: "unpaid", plan, pastDue: true };
  }
  if (status === "unpaid" || status === "paused") return { kind: "unpaid", plan };
  // 終わりの時刻を取り込む前に書いた行は、期間の終わりで代える。
  return { kind: "ended", endedAt: row.ended_at ?? end };
}
