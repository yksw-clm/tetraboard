import { logError } from "@tetraboard/error-log";
import { readBodyBytes } from "../read-body";
import { premiumConfig, type PremiumConfig } from "./config";
import { createStripe, StripeApiError } from "./stripe";
import { stripeId, stripeObject } from "./stripe-json";
import {
  currentSubscription,
  listSubscriptions,
  parseSubscription,
  payingSubscription,
  subscriptionIdPattern,
  syncSubscription,
  type Subscription,
} from "./subscription";

const eventTypes = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "subscription_schedule.created",
  "subscription_schedule.updated",
  "subscription_schedule.released",
  "subscription_schedule.canceled",
  "subscription_schedule.completed",
  "subscription_schedule.aborted",
  "invoice.paid",
  "invoice.payment_failed",
] as const;
type EventType = (typeof eventTypes)[number];
const acceptedEvents = new Set<string>(eventTypes);

export async function verifyStripeSignature(
  header: string | null,
  rawBytes: Uint8Array,
  secret: string,
  nowSeconds: number,
): Promise<boolean> {
  if (!header) return false;
  let timestamp: string | undefined;
  const signatures: Uint8Array<ArrayBuffer>[] = [];
  for (const part of header.split(",")) {
    const [name, value, extra] = part.trim().split("=");
    if (name === "t") {
      if (timestamp !== undefined || !value || !/^\d+$/.test(value) || extra !== undefined)
        return false;
      timestamp = value;
    } else if (name === "v1" && value && /^[0-9a-f]{64}$/i.test(value) && extra === undefined) {
      const signature = new Uint8Array(32);
      for (let i = 0; i < signature.length; i++)
        signature[i] = Number.parseInt(value.slice(i * 2, i * 2 + 2), 16);
      signatures.push(signature);
    }
  }
  if (!timestamp || !signatures.length || Math.abs(nowSeconds - Number(timestamp)) > 300)
    return false;
  const encoder = new TextEncoder();
  const prefix = encoder.encode(`${timestamp}.`);
  const signed = new Uint8Array(prefix.length + rawBytes.length);
  signed.set(prefix);
  signed.set(rawBytes, prefix.length);
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  for (const signature of signatures) {
    if (await crypto.subtle.verify("HMAC", key, signature, signed)) return true;
  }
  return false;
}

function eventSubscriptionId(type: EventType, payload: unknown): string | undefined {
  const object = stripeObject(stripeObject(payload)?.object);
  if (type === "checkout.session.completed") {
    return typeof object?.subscription === "string"
      ? stripeId(object.subscription, subscriptionIdPattern)
      : undefined;
  }
  if (type === "invoice.paid" || type === "invoice.payment_failed") {
    const details = stripeObject(stripeObject(object?.parent)?.subscription_details);
    return stripeId(details?.subscription ?? object?.subscription, subscriptionIdPattern);
  }
  if (type.startsWith("subscription_schedule.")) {
    return stripeId(object?.subscription ?? object?.released_subscription, subscriptionIdPattern);
  }
  return stripeId(object?.id, subscriptionIdPattern);
}

type Stripe = ReturnType<typeof createStripe>;

type Context = { stripe: Stripe; db: D1Database; config: PremiumConfig; now: () => number };

async function refundInvoice(stripe: Stripe, invoiceId: string) {
  const invoice = stripeObject(
    await stripe.get(`/v1/invoices/${invoiceId}`, { expand: ["payments"] }),
  );
  if (!invoice || typeof invoice.amount_paid !== "number" || typeof invoice.status !== "string") {
    throw new StripeApiError(502);
  }
  if (invoice.status !== "paid" || invoice.amount_paid <= 0) return 0;
  const payments = stripeObject(invoice.payments)?.data;
  if (!Array.isArray(payments)) throw new StripeApiError(502);
  let count = 0;
  for (const entry of payments) {
    const payment = stripeObject(entry);
    const source = stripeObject(payment?.payment);
    if (payment?.status !== "paid" || source?.type !== "payment_intent") continue;
    const intent = stripeId(source.payment_intent, /^pi_[A-Za-z0-9]+$/);
    if (!intent) throw new StripeApiError(502);
    try {
      await stripe.post(
        "/v1/refunds",
        { payment_intent: intent },
        {
          idempotencyKey: `tb-refund-${invoiceId}-${intent}`,
        },
      );
      count++;
    } catch (error) {
      if (!(
        error instanceof StripeApiError &&
        error.status === 400 &&
        error.code === "charge_already_refunded"
      ))
        throw error;
    }
  }
  return count;
}

async function cancelSubscription(stripe: Stripe, subscriptionId: string) {
  const path = `/v1/subscriptions/${subscriptionId}`;
  try {
    await stripe.del(path);
  } catch (error) {
    if (!(error instanceof StripeApiError && error.status >= 400 && error.status < 500))
      throw error;
    const current = parseSubscription(await stripe.get(path));
    if (current?.status !== "canceled") throw error;
  }
}

async function cancelWithRefund(stripe: Stripe, subscription: Subscription, refund: boolean) {
  const count =
    refund && subscription.latestInvoice
      ? await refundInvoice(stripe, subscription.latestInvoice)
      : 0;
  await cancelSubscription(stripe, subscription.id);
  return count;
}

async function processSubscription(context: Context, subscriptionId: string) {
  const { stripe, db, config } = context;
  const result = await syncSubscription({ ...context, subscriptionId });
  if (!("subscription" in result)) return;
  const { subscription } = result;
  if (result.kind === "no_owner") {
    // 手元の開発では、本人のいない契約を片付けない。
    if (config.envName === "local") return;
    const accountId = subscription.metadata.account_id;
    if (
      accountId &&
      subscription.status !== "canceled" &&
      subscription.status !== "incomplete_expired"
    ) {
      const owner = await db.prepare("SELECT 1 FROM accounts WHERE id = ?").bind(accountId).first();
      if (owner) logError("premium_owner_missing", { subscription: subscription.id });
      else {
        const count = await cancelWithRefund(stripe, subscription, true);
        logError("premium_orphan_cancelled", { subscription: subscription.id, count });
      }
    }
  } else if (currentSubscription(subscription.status)) {
    const current = (await listSubscriptions(stripe, config, subscription.customer))
      .filter(({ status }) => currentSubscription(status))
      .toSorted(
        (a, b) =>
          Number(payingSubscription(b.status)) - Number(payingSubscription(a.status)) ||
          a.created - b.created ||
          (a.id < b.id ? -1 : Number(a.id > b.id)),
      );
    for (const duplicate of current.slice(1)) {
      const count = await cancelWithRefund(stripe, duplicate, payingSubscription(duplicate.status));
      const synced = await syncSubscription({ ...context, subscriptionId: duplicate.id });
      if (synced.kind === "foreign" || synced.kind === "rejected") throw new StripeApiError(502);
      logError("premium_duplicate_cancelled", { subscription: duplicate.id, count });
    }
  }
}

// Stripe の待ち時間より短く切り上げて 500 を返し、やり直してもらう。
const WEBHOOK_STRIPE_BUDGET_MS = 8_000;

const received = () => Response.json({ received: true });

export async function handleStripeWebhook({
  request,
  env,
  fetch,
  now = Date.now,
}: {
  request: Request;
  env: Parameters<typeof premiumConfig>[0] & { DB: D1Database };
  fetch?: typeof globalThis.fetch;
  now?: () => number;
}): Promise<Response> {
  const config = premiumConfig(env);
  if (!config.ok) return new Response(null, { status: 503 });
  const bytes = await readBodyBytes(request, 256 * 1024).catch(() => null);
  if (bytes === "too_large") return new Response(null, { status: 413 });
  if (
    !bytes ||
    !(await verifyStripeSignature(
      request.headers.get("Stripe-Signature"),
      bytes,
      config.webhookSecret,
      Math.floor(now() / 1000),
    ))
  )
    return new Response(null, { status: 400 });
  let event;
  try {
    event = stripeObject(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)));
  } catch {
    return new Response(null, { status: 400 });
  }
  if (event?.livemode !== config.livemode) {
    logError("premium_config_invalid", { code: "livemode_mismatch" });
    return new Response(null, { status: 400 });
  }
  if (typeof event.type !== "string") return new Response(null, { status: 400 });
  if (!acceptedEvents.has(event.type)) return received();
  const type = event.type as EventType;
  const subscriptionId = eventSubscriptionId(type, event.data);
  if (!subscriptionId) return received();
  try {
    // 取り直して上書きする形なので、途中で打ち切っても Stripe のやり直しで同じ結果になる。
    const stripe = createStripe({
      secretKey: config.secretKey,
      fetch,
      deadline: AbortSignal.timeout(WEBHOOK_STRIPE_BUDGET_MS),
    });
    await processSubscription({ stripe, db: env.DB, config, now }, subscriptionId);
    return received();
  } catch (error) {
    logError("premium_webhook_failed", {
      code: type,
      status: error instanceof StripeApiError ? error.status : 500,
    });
    return new Response(null, { status: 500 });
  }
}
