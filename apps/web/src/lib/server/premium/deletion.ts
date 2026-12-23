import { logError } from "@tetraboard/error-log";
import { accountIds } from "@tetraboard/account-deletion";
import { premiumConfig } from "./config";
import { createStripe, StripeApiError } from "./stripe";
import { stripeId, stripeObject } from "./stripe-json";

type Stripe = Pick<ReturnType<typeof createStripe>, "get" | "post" | "del">;
type PremiumEnv = Parameters<typeof premiumConfig>[0];

const customerIdPattern = /^cus_[A-Za-z0-9]+$/;
const sessionIdPattern = /^cs_(?:test|live)_[A-Za-z0-9]+$/;

// 退会の前に Stripe を待つ時間の合計。画面の要求が切れる前に断れるようにする。
const DELETION_STRIPE_BUDGET_MS = 15_000;

function missing(error: unknown) {
  return error instanceof StripeApiError && error.status === 404;
}

/** 本人と統合元の Stripe の顧客。統合元はゲストなので、ふつうは本人の分だけ。 */
async function readCustomers(db: D1Database, accountId: string): Promise<string[]> {
  const { results } = await db
    .prepare(`SELECT stripe_customer_id FROM premium_customers WHERE account_id IN (${accountIds})`)
    .bind(accountId)
    .all<{ stripe_customer_id: string }>();
  return results.map((row) => row.stripe_customer_id);
}

/**
 * 申し込みの途中の Checkout を閉じる。閉じられなくても退会は続ける。
 * 顧客を消したあとに払われた契約は、本人のいない契約として返金して止める（ADR 0128）。
 */
async function expireOpenCheckouts(stripe: Stripe, customer: string) {
  try {
    const list = stripeObject(
      await stripe.get("/v1/checkout/sessions", { customer, status: "open", limit: 100 }),
    );
    const sessions = Array.isArray(list?.data) ? list.data : [];
    for (const session of sessions) {
      const id = stripeId(stripeObject(session)?.id, sessionIdPattern);
      if (id) await stripe.post(`/v1/checkout/sessions/${id}/expire`, {}).catch(() => {});
    }
  } catch (error) {
    if (!missing(error)) logError("premium_deletion_failed", { code: "checkout" });
  }
}

/**
 * 退会の前に、Stripe の顧客を消して契約をすぐに止める。返金はしない（ADR 0124 の決定 6）。
 * もう顧客がいなければ止まっているとみなす。止められないときは false を返し、退会を断る。
 */
export async function stopPremiumBeforeDeletion({
  db,
  env,
  accountId,
  fetch,
}: {
  db: D1Database;
  env: PremiumEnv;
  accountId: string;
  fetch?: typeof globalThis.fetch;
}): Promise<boolean> {
  const customers = await readCustomers(db, accountId);
  if (customers.length === 0) return true;
  const config = premiumConfig(env, { quiet: true });
  if (!config.ok) {
    logError("premium_deletion_failed", { code: config.code });
    return false;
  }
  const stripe = createStripe({
    secretKey: config.secretKey,
    fetch,
    deadline: AbortSignal.timeout(DELETION_STRIPE_BUDGET_MS),
  });
  try {
    for (const customer of customers) {
      if (!customerIdPattern.test(customer)) throw new StripeApiError(0);
      await expireOpenCheckouts(stripe, customer);
      try {
        // 顧客を消すと、Stripe はその顧客の契約をすぐに止める。日割りの請求も返金もしない。
        await stripe.del(`/v1/customers/${customer}`);
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
    return true;
  } catch (error) {
    logError("premium_deletion_failed", {
      status: error instanceof StripeApiError ? error.status : 500,
    });
    return false;
  }
}
