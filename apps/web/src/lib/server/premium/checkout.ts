import { logError } from "@tetraboard/error-log";
import type { PremiumConfig } from "./config";
import { isPremium, readPremiumUntil } from "./entitlement";
import { StripeApiError, type createStripe } from "./stripe";
import { stripeId, stripeObject } from "./stripe-json";
import {
  currentSubscription,
  listSubscriptions,
  subscriptionIdPattern,
  syncSubscription,
} from "./subscription";

type CheckoutContext = {
  stripe: ReturnType<typeof createStripe>;
  db: D1Database;
  config: PremiumConfig;
  accountId: string;
  now?: () => number;
};

type Redirect = { kind: "redirect"; url: string };

async function createCustomer(
  stripe: CheckoutContext["stripe"],
  metadata: { account_id: string; tetraboard_env: string },
  // 消えた顧客の作り直しでは、前の顧客ごとに別の冪等キーにする。同じキーは 24 時間、消えた顧客を返す。
  replacing?: string,
): Promise<string> {
  const options = {
    idempotencyKey: `tb-customer-${metadata.tetraboard_env}-${metadata.account_id}${replacing ? `-${replacing}` : ""}`,
  };
  for (let attempt = 0; ; attempt++) {
    try {
      const payload = await stripe.post(
        "/v1/customers",
        { metadata, preferred_locales: ["ja"] },
        options,
      );
      const customer = stripeId(payload, /^cus_[A-Za-z0-9]+$/);
      if (!customer) throw new StripeApiError(502);
      return customer;
    } catch (error) {
      if (
        attempt === 2 ||
        !(error instanceof StripeApiError && error.code === "idempotency_key_in_use")
      )
        throw error;
      await new Promise<void>((resolve) => setTimeout(resolve, 100 * (attempt + 1)));
    }
  }
}

function customerFor(db: D1Database, accountId: string) {
  return db
    .prepare("SELECT stripe_customer_id FROM premium_customers WHERE account_id = ?")
    .bind(accountId)
    .first<string>("stripe_customer_id");
}

/**
 * 退会で Stripe の顧客を消したあと、退会が終わらなかった人の行には消えた顧客が残る（ADR 0136）。
 * そのときだけ顧客を作り直して行を置き換える。同時に来ても同じ冪等キーなので顧客は 1 つになる。
 */
async function usableCustomer(
  { stripe, db, config, accountId }: CheckoutContext,
  customer: string | null,
): Promise<string | null> {
  if (!customer) return null;
  // 404 は鍵や環境の取り違えでも起きるので、200 で deleted: true が返ったときだけ作り直す。
  const path = `/v1/customers/${customer}`;
  const existing = stripeObject(await stripe.get(path));
  if (existing?.deleted !== true) {
    const locales = existing?.preferred_locales;
    if (!Array.isArray(locales) || !locales.includes("ja")) {
      try {
        await stripe.post(path, { preferred_locales: ["ja"] });
      } catch (error) {
        // Stripe の失敗は stripe.ts で記録済み。明細の言語のために申し込みや管理を止めない。
        if (!(error instanceof StripeApiError)) throw error;
      }
    }
    return customer;
  }
  const created = await createCustomer(
    stripe,
    { account_id: accountId, tetraboard_env: config.envName },
    customer,
  );
  await db
    .prepare(
      "UPDATE premium_customers SET stripe_customer_id = ? WHERE account_id = ? AND stripe_customer_id = ?",
    )
    .bind(created, accountId, customer)
    .run();
  const current = await customerFor(db, accountId);
  if (!current) throw new Error("決済の顧客を保存できませんでした");
  return current;
}

function stripeRedirect(payload: unknown, origin: string): Redirect {
  const url = stripeObject(payload)?.url;
  if (typeof url !== "string") throw new StripeApiError(502);
  const parsed = URL.parse(url);
  if (parsed?.origin !== origin || parsed.username || parsed.password)
    throw new StripeApiError(502);
  return { kind: "redirect", url };
}

export async function startCheckout({
  stripe,
  db,
  config,
  accountId,
  now = Date.now,
  plan,
  amount,
  currency,
  successUrl,
  cancelUrl,
}: CheckoutContext & {
  plan: "month" | "year";
  amount: number;
  currency: string;
  successUrl: string;
  cancelUrl: string;
}): Promise<{ kind: "closed" | "guest" | "manage" | "price_mismatch" } | Redirect> {
  if (!config.checkoutOpen) return { kind: "closed" };
  if (
    !(await db
      .prepare("SELECT 1 FROM account_identities WHERE account_id = ? LIMIT 1")
      .bind(accountId)
      .first())
  ) {
    return { kind: "guest" };
  }
  if (isPremium(await readPremiumUntil(db, accountId), now())) return { kind: "manage" };

  const metadata = { account_id: accountId, tetraboard_env: config.envName };
  let customer = await usableCustomer(
    { stripe, db, config, accountId },
    await customerFor(db, accountId),
  );
  if (customer) {
    const subscriptions = (await listSubscriptions(stripe, config, customer)).filter(({ status }) =>
      currentSubscription(status),
    );
    for (const { id } of subscriptions) {
      await syncSubscription({ stripe, db, config, subscriptionId: id, now });
    }
    if (subscriptions.length > 0) return { kind: "manage" };
  }
  if (!successUrl.includes("{CHECKOUT_SESSION_ID}"))
    throw new Error("Checkout の戻り先に Session の印がありません");
  if (!customer) {
    const created = await createCustomer(stripe, metadata);
    await db
      .prepare(`
      INSERT INTO premium_customers (account_id, stripe_customer_id, created_at) VALUES (?, ?, ?)
      ON CONFLICT(account_id) DO NOTHING
    `)
      .bind(accountId, created, now())
      .run();
    customer = await customerFor(db, accountId);
    if (!customer) throw new Error("決済の顧客を保存できませんでした");
  }

  const payload = await stripe.post("/v1/checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: accountId,
    line_items: [{ price: config.prices[plan], quantity: 1 }],
    success_url: successUrl,
    cancel_url: cancelUrl,
    locale: "ja",
    adaptive_pricing: { enabled: false },
    expires_at: Math.ceil(now() / 1000) + 31 * 60,
    metadata,
    subscription_data: { metadata },
    custom_text: {
      submit: {
        message:
          "解約するまで自動で更新します。解約は TetraBoard の設定からいつでもでき、払った期間の終わりまで使えます。途中で解約しても返金はしません。",
      },
    },
  });
  const checkout = stripeObject(payload);
  if (checkout?.amount_total !== amount || checkout.currency !== currency) {
    logError("premium_price_mismatch", { plan });
    const id = stripeId(payload, checkoutSessionId);
    if (id) await stripe.post(`/v1/checkout/sessions/${id}/expire`, {}).catch(() => {});
    return { kind: "price_mismatch" };
  }
  return stripeRedirect(payload, "https://checkout.stripe.com");
}

const checkoutSessionId = /^cs_(test|live)_[A-Za-z0-9]+$/;

export async function completeCheckout({
  stripe,
  db,
  config,
  accountId,
  now,
  sessionId,
}: CheckoutContext & { sessionId: string }): Promise<
  { kind: "invalid" | "pending" | "expired" } | { kind: "done"; premiumUntil: number | null }
> {
  if (sessionId.length > 255 || !checkoutSessionId.test(sessionId)) return { kind: "invalid" };
  let payload: unknown;
  try {
    payload = await stripe.get(`/v1/checkout/sessions/${sessionId}`);
  } catch (error) {
    if (error instanceof StripeApiError && error.status === 404) return { kind: "invalid" };
    throw error;
  }
  const session = stripeObject(payload);
  if (!session || typeof session.livemode !== "boolean") return { kind: "invalid" };
  if (session.livemode !== config.livemode) {
    logError("premium_config_invalid", { code: "livemode_mismatch" });
    return { kind: "invalid" };
  }
  const customer = await customerFor(db, accountId);
  if (
    !customer ||
    session.client_reference_id !== accountId ||
    stripeId(session.customer, /^cus_[A-Za-z0-9]+$/) !== customer
  )
    return { kind: "invalid" };
  if (session.status === "expired") return { kind: "expired" };
  if (session.status === "open") return { kind: "pending" };
  if (session.status !== "complete") return { kind: "invalid" };
  if (session.payment_status === "unpaid") return { kind: "pending" };
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required")
    return { kind: "invalid" };
  const subscriptionId = stripeId(session.subscription, subscriptionIdPattern);
  if (!subscriptionId) return { kind: "invalid" };
  const result = await syncSubscription({ stripe, db, config, subscriptionId, now });
  if ((result.kind !== "written" && result.kind !== "stale") || result.accountId !== accountId) {
    return { kind: "invalid" };
  }
  return { kind: "done", premiumUntil: await readPremiumUntil(db, accountId) };
}

export async function openPortal({
  stripe,
  db,
  config,
  accountId,
  returnUrl,
}: CheckoutContext & { returnUrl: string }): Promise<{ kind: "none" } | Redirect> {
  const customer = await usableCustomer(
    { stripe, db, config, accountId },
    await customerFor(db, accountId),
  );
  if (!customer) return { kind: "none" };
  return stripeRedirect(
    await stripe.post("/v1/billing_portal/sessions", {
      customer,
      return_url: returnUrl,
    }),
    "https://billing.stripe.com",
  );
}
