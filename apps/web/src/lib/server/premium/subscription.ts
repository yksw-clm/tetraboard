import type { PremiumPlan } from "#lib/premium/plans.ts";
import { logError } from "@tetraboard/error-log";
import type { PremiumConfig } from "./config";
import { StripeApiError, type createStripe } from "./stripe";
import { stripeId, stripeObject as object } from "./stripe-json";

export const subscriptionIdPattern = /^sub_[A-Za-z0-9]+$/;

function timestamp(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value * 1000) &&
    Number.isInteger(value) &&
    value >= 0
  );
}

function parseFields(value: unknown) {
  const data = object(value);
  if (!data) return null;
  const { id, status, livemode, created, cancel_at_period_end, cancel_at, ended_at } = data;
  const customer = typeof data.customer === "string" ? data.customer : object(data.customer)?.id;
  const metadata = object(data.metadata);
  const accountId = metadata?.account_id;
  const envName = metadata?.tetraboard_env;
  const items = object(data.items)?.data;
  const item = Array.isArray(items) ? object(items[0]) : undefined;
  const start = item?.current_period_start;
  const end = item?.current_period_end;
  const plan = object(object(item?.price)?.recurring)?.interval;
  if (
    typeof id !== "string" ||
    !subscriptionIdPattern.test(id) ||
    typeof customer !== "string" ||
    !customer ||
    typeof status !== "string" ||
    !status ||
    typeof livemode !== "boolean" ||
    !metadata ||
    (accountId !== undefined && typeof accountId !== "string") ||
    (envName !== undefined && typeof envName !== "string") ||
    !timestamp(start) ||
    !timestamp(end) ||
    end < start ||
    !timestamp(created) ||
    typeof cancel_at_period_end !== "boolean" ||
    (cancel_at != null && !timestamp(cancel_at)) ||
    (ended_at != null && !timestamp(ended_at)) ||
    typeof plan !== "string" ||
    !plan
  )
    return null;

  return {
    id,
    customer,
    status,
    livemode,
    metadata: { account_id: accountId, tetraboard_env: envName },
    plan,
    currentPeriodStart: start * 1000,
    currentPeriodEnd: end * 1000,
    // 今の期間の終わりまでに止まる予約だけを数える。何期か先の日付は、まだ更新が続く。
    cancelAtPeriodEnd: cancel_at_period_end || (cancel_at != null && cancel_at <= end),
    // 期間の途中で終わった契約（すぐの解約、支払いの失敗のあとの解約、退会）は、期間の終わりより前になる。
    endedAt: ended_at == null ? null : ended_at * 1000,
    created,
    latestInvoice: stripeId(data.latest_invoice, /^in_[A-Za-z0-9]+$/),
  };
}

function knownPlan(fields: NonNullable<ReturnType<typeof parseFields>>) {
  const { plan } = fields;
  return plan === "month" || plan === "year" ? { ...fields, plan } : null;
}

export function parseSubscription(value: unknown) {
  const fields = parseFields(value);
  return fields && knownPlan(fields);
}

export type Subscription = NonNullable<ReturnType<typeof parseSubscription>>;

export function payingSubscription(status: string): boolean {
  return status === "active" || status === "trialing";
}

export function currentSubscription(status: string): boolean {
  return (
    payingSubscription(status) ||
    status === "past_due" ||
    status === "unpaid" ||
    status === "paused"
  );
}

export async function listSubscriptions(
  stripe: Pick<ReturnType<typeof createStripe>, "get">,
  config: Pick<PremiumConfig, "livemode" | "envName">,
  customer: string,
): Promise<Subscription[]> {
  const subscriptions = new Map<string, Subscription>();
  let startingAfter: string | undefined;
  for (let page = 0; page < 5; page++) {
    const result = object(
      await stripe.get("/v1/subscriptions", {
        customer,
        status: "all",
        limit: 100,
        starting_after: startingAfter,
      }),
    );
    if (!Array.isArray(result?.data) || typeof result.has_more !== "boolean")
      throw new StripeApiError(502);
    for (const value of result.data) {
      const subscription = parseSubscription(value);
      if (
        subscription &&
        subscription.customer === customer &&
        subscription.livemode === config.livemode &&
        subscription.metadata.tetraboard_env === config.envName
      ) {
        subscriptions.set(subscription.id, subscription);
      }
    }
    if (!result.has_more) return [...subscriptions.values()];
    const cursor = stripeId(object(result.data.at(-1))?.id, subscriptionIdPattern);
    if (!cursor || cursor === startingAfter) throw new StripeApiError(502);
    startingAfter = cursor;
  }
  throw new StripeApiError(502);
}

export type ScheduledPlan = PremiumPlan | "unknown" | null;

async function readScheduledPlan(
  stripe: Pick<ReturnType<typeof createStripe>, "get">,
  prices: PremiumConfig["prices"],
  schedule: unknown,
  subscription: Subscription,
): Promise<ScheduledPlan> {
  if (schedule == null) return null;
  if (typeof schedule !== "string" || !/^sub_sched_[A-Za-z0-9]+$/.test(schedule)) return "unknown";
  const phases = object(await stripe.get(`/v1/subscription_schedules/${schedule}`))?.phases;
  if (!Array.isArray(phases)) return "unknown";

  const end = subscription.currentPeriodEnd / 1000;
  let next: { start: number; phase: Record<string, unknown> } | undefined;
  for (const value of phases) {
    const phase = object(value);
    const start = phase?.start_date;
    if (!phase || !timestamp(start)) return "unknown";
    if (start >= end && (!next || start < next.start)) next = { start, phase };
  }
  const items = next?.phase.items;
  const price = Array.isArray(items) ? object(items[0])?.price : undefined;
  const priceId = typeof price === "string" ? price : object(price)?.id;
  const plan = priceId === prices.month ? "month" : priceId === prices.year ? "year" : "unknown";
  return plan === subscription.plan ? null : plan;
}

type SyncResult =
  | { kind: "rejected" | "foreign" }
  | { kind: "no_owner"; subscription: Subscription }
  | { kind: "written" | "stale"; subscription: Subscription; accountId: string };

export async function syncSubscription({
  stripe,
  db,
  config,
  subscriptionId,
  now = Date.now,
}: {
  stripe: Pick<ReturnType<typeof createStripe>, "get">;
  db: D1Database;
  config: Pick<PremiumConfig, "livemode" | "envName" | "prices">;
  subscriptionId: string;
  now?: () => number;
}): Promise<SyncResult> {
  if (!subscriptionIdPattern.test(subscriptionId)) return { kind: "rejected" };
  const stamp = now();
  const payload = object(await stripe.get(`/v1/subscriptions/${subscriptionId}`));
  const fields = parseFields(payload);
  if (!fields || fields.id !== subscriptionId) return { kind: "rejected" };
  if (fields.livemode !== config.livemode) {
    logError("premium_config_invalid", { code: "livemode_mismatch" });
    return { kind: "rejected" };
  }
  if (fields.metadata.tetraboard_env !== config.envName) return { kind: "foreign" };
  const subscription = knownPlan(fields);
  if (!subscription) {
    logError("premium_config_invalid", { code: "unknown_plan" });
    return { kind: "rejected" };
  }
  const scheduledPlan = await readScheduledPlan(
    stripe,
    config.prices,
    payload?.schedule,
    subscription,
  );
  const [write, owner] = await db.batch<{ account_id: string }>([
    db
      .prepare(`
      INSERT INTO premium_subscriptions (
        subscription_id, account_id, status, plan, current_period_start, current_period_end,
        cancel_at_period_end, updated_at, scheduled_plan, ended_at
      )
      SELECT ?, account_id, ?, ?, ?, ?, ?, ?, ?, ?
      FROM premium_customers WHERE stripe_customer_id = ?
      ON CONFLICT(subscription_id) DO UPDATE SET
        account_id = excluded.account_id,
        status = excluded.status,
        plan = excluded.plan,
        current_period_start = excluded.current_period_start,
        current_period_end = excluded.current_period_end,
        cancel_at_period_end = excluded.cancel_at_period_end,
        scheduled_plan = excluded.scheduled_plan,
        -- 終わった契約は戻らないので、一度入った終わりの時刻は消さない。
        ended_at = COALESCE(excluded.ended_at, premium_subscriptions.ended_at),
        updated_at = excluded.updated_at
      WHERE excluded.updated_at >= premium_subscriptions.updated_at
    `)
      .bind(
        subscription.id,
        subscription.status,
        subscription.plan,
        subscription.currentPeriodStart,
        subscription.currentPeriodEnd,
        Number(subscription.cancelAtPeriodEnd),
        stamp,
        scheduledPlan,
        subscription.endedAt,
        subscription.customer,
      ),
    db
      .prepare("SELECT account_id FROM premium_customers WHERE stripe_customer_id = ?")
      .bind(subscription.customer),
  ]);
  const accountId = owner?.results[0]?.account_id;
  if (accountId === undefined) return { kind: "no_owner", subscription };
  return { kind: write?.meta.changes ? "written" : "stale", subscription, accountId };
}
