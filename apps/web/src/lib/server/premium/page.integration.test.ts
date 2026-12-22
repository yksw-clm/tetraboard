import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import type { UsageDataPoint } from "@tetraboard/usage-events";
import { fakeStripe } from "../../../../test/fake-stripe";
import { actions, load } from "../../../routes/(app)/premium/+page.server";
import { safeReturnTo } from "../auth/flow";
import type { Session } from "../account/session";
import { PREMIUM_GRACE_MS } from "./entitlement";

const accountId = "premium-page-account";
const member: Session = { accountId, suspension: null };
const customer = "cus_page";
const subscription = "sub_page";
const checkoutSession = "cs_test_page";
const notFound = { status: 404 };
const login = { status: 303, location: "/login?returnTo=%2Fpremium" };

function setup(open = true, allowed = true) {
  const fake = fakeStripe();
  vi.stubGlobal("fetch", fake.fetch);
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: allowed }));
  const events: UsageDataPoint[] = [];
  const testEnv = {
    ...env,
    DEPLOY_ENV: undefined,
    PREMIUM_CHECKOUT: open ? "open" : "closed",
    STRIPE_SECRET_KEY: "sk_test_fake",
    STRIPE_WEBHOOK_SECRET: "whsec_fake",
    STRIPE_PRICE_MONTH: "price_month",
    STRIPE_PRICE_YEAR: "price_year",
    PREMIUM_RATE_LIMITER: { limit },
    USAGE_EVENTS: { writeDataPoint: (point: UsageDataPoint) => events.push(point) },
  };
  return {
    fake,
    events,
    limit,
    page: (query = "", session: Session | null = member) =>
      withEnv(testEnv, () =>
        load({
          url: new URL(`https://example.test/premium${query}`),
          locals: { session },
          parent: async () => ({ account: { state: session ? "member" : "none" } }),
        } as Parameters<typeof load>[0]),
      ),
    portal: (session: Session | null = member) =>
      withEnv(testEnv, () =>
        actions.portal({
          url: new URL("https://example.test/premium?/portal"),
          locals: { session },
        } as Parameters<typeof actions.portal>[0]),
      ),
    checkout: (plan = "month", session: Session | null = member) =>
      withEnv(testEnv, () => {
        const url = new URL("https://example.test/premium?/checkout");
        const request = new Request(url, { method: "POST", body: new URLSearchParams({ plan }) });
        return actions.checkout({ request, url, locals: { session } } as Parameters<
          typeof actions.checkout
        >[0]);
      }),
  };
}

async function saveAccount(registered = true, hasCustomer = false) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    ...(registered
      ? [
          env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
            accountId,
            accountId,
          ),
        ]
      : []),
    ...(hasCustomer
      ? [env.DB.prepare("INSERT INTO premium_customers VALUES (?, ?, 0)").bind(accountId, customer)]
      : []),
  ]);
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("受付が閉じていると表示も申し込みも 404", async () => {
  const { page, checkout, fake } = setup(false);
  await expect(page()).rejects.toMatchObject(notFound);
  await expect(checkout()).rejects.toMatchObject(notFound);
  await expect(page("?session_id=invalid")).rejects.toMatchObject(notFound);
  const returnTo = `/premium?session_id=${checkoutSession}`;
  const redirect = new URL("/login", "https://example.test");
  redirect.searchParams.set("returnTo", returnTo);
  await expect(page(`?session_id=${checkoutSession}`, null)).rejects.toMatchObject({
    status: 303,
    location: redirect.pathname + redirect.search,
  });
  expect(safeReturnTo(redirect.searchParams.get("returnTo"))).toBe(returnTo);
  await expect(page("?canceled=1")).resolves.toMatchObject({
    offered: false,
    returned: "canceled",
    perks: [],
    legalLinks: [],
  });
  expect(fake.requests).toHaveLength(0);
});

test("受付が閉じていても支払いを確かめ、更新日と資格の期限を返す", async () => {
  await saveAccount(true, true);
  const { page, fake, events } = setup(false);
  const start = Math.floor(Date.now() / 1000);
  const end = start + 30 * 86400;
  fake.sessions.set(checkoutSession, {
    livemode: false,
    client_reference_id: accountId,
    customer,
    status: "complete",
    payment_status: "paid",
    subscription,
  });
  fake.subscriptions.set(subscription, {
    id: subscription,
    customer,
    status: "active",
    livemode: false,
    created: start,
    metadata: { account_id: accountId, tetraboard_env: "local" },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          current_period_start: start,
          current_period_end: end,
          price: { recurring: { interval: "month" } },
        },
      ],
    },
  });
  await expect(page(`?session_id=${checkoutSession}`)).resolves.toMatchObject({
    offered: false,
    returned: "done",
    perks: [],
    legalLinks: [],
    premium: true,
    premiumUntil: end * 1000 + PREMIUM_GRACE_MS,
    nextRenewal: end * 1000,
    premiumSummary: null,
  });
  expect(events.map(({ blobs }) => blobs)).toEqual([["premium_checkout_returned", "", "", "done"]]);
});

test("未ログインとゲストはログインへ送り、Stripe を呼ばない", async () => {
  await saveAccount(false);
  const { checkout, fake } = setup();
  await expect(checkout("month", null)).rejects.toMatchObject(login);
  await expect(checkout()).rejects.toMatchObject(login);
  expect(fake.requests).toHaveLength(0);
});

test("利用停止、無効なプラン、回数超過は Stripe を呼ぶ前に断る", async () => {
  const { checkout, fake, limit } = setup(true, false);
  await expect(
    checkout("month", { ...member, suspension: { reason: "spam", endsAt: null } }),
  ).resolves.toMatchObject({ status: 403, data: { code: "account_suspended" } });
  await expect(checkout("week")).resolves.toMatchObject({ status: 400 });
  expect(limit).not.toHaveBeenCalled();
  await expect(checkout()).resolves.toMatchObject({ status: 429 });
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: `premium:${accountId}` });
  expect(fake.requests).toHaveLength(0);
});

test("年払いの Checkout を作り Stripe へ送る", async () => {
  await saveAccount();
  const { checkout, fake, events } = setup();
  await expect(checkout("year")).rejects.toMatchObject({
    status: 303,
    location: "https://checkout.stripe.com/c/pay/fake",
  });
  const session = new URLSearchParams(fake.requests[1]?.body);
  expect(session.get("line_items[0][price]")).toBe("price_year");
  expect(session.get("success_url")).toBe(
    "https://example.test/premium?session_id={CHECKOUT_SESSION_ID}",
  );
  expect(session.get("cancel_url")).toBe("https://example.test/premium?canceled=1");
  expect(events.map(({ blobs }) => blobs)).toEqual([["premium_checkout_started", "", "year", ""]]);
});

test("入っている人は契約を作らず Premium へ戻す", async () => {
  await saveAccount();
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO premium_subscriptions VALUES (?, ?, 'active', 'month', ?, ?, 0, 0)",
  )
    .bind(subscription, accountId, now, now + 60_000)
    .run();
  const { checkout, fake } = setup();
  await expect(checkout()).rejects.toMatchObject({ status: 303, location: "/premium" });
  expect(fake.requests).toHaveLength(0);
});

test("支払いの確認中とキャンセルを計測する", async () => {
  await saveAccount(true, true);
  const { page, fake, events } = setup();
  fake.sessions.set(checkoutSession, {
    livemode: false,
    client_reference_id: accountId,
    customer,
    status: "open",
    payment_status: "unpaid",
  });
  await expect(page(`?session_id=${checkoutSession}`)).resolves.toMatchObject({
    returned: "pending",
    premium: false,
  });
  await expect(page("?canceled=1")).resolves.toMatchObject({ returned: "canceled" });
  expect(events.map(({ blobs }) => blobs)).toEqual([
    ["premium_checkout_returned", "", "", "pending"],
    ["premium_checkout_returned", "", "", "canceled"],
  ]);
});

test("Stripe の失敗は画面に返し、計測には書かない", async () => {
  await saveAccount();
  const { page, checkout, fake, events } = setup();
  fake.respondNext(Response.json({}, { status: 500 }), "/v1/customers");
  await expect(checkout()).resolves.toMatchObject({
    status: 502,
    data: { code: "stripe_failed" },
  });
  fake.respondNext(Response.json({}, { status: 500 }), `/v1/checkout/sessions/${checkoutSession}`);
  await expect(page(`?session_id=${checkoutSession}`)).resolves.toMatchObject({
    returned: "error",
  });
  expect(events).toHaveLength(0);
});

test("以前の契約の猶予が切れていたら Checkout を作らず、利用停止中もポータルを開ける", async () => {
  await saveAccount(true, true);
  const { checkout, portal, fake } = setup();
  const end = Math.floor(Date.now() / 1000);
  const start = end - 30 * 86400;
  fake.subscriptions.set(subscription, {
    id: subscription,
    customer,
    status: "past_due",
    livemode: false,
    created: start,
    metadata: { account_id: accountId, tetraboard_env: "local" },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          current_period_start: start,
          current_period_end: end,
          price: { recurring: { interval: "month" } },
        },
      ],
    },
  });
  await expect(checkout()).resolves.toMatchObject({ status: 409, data: { code: "payment_issue" } });
  expect(fake.requests.some(({ path }) => path === "/v1/checkout/sessions")).toBe(false);
  await expect(
    portal({ ...member, suspension: { reason: "spam", endsAt: null } }),
  ).rejects.toMatchObject({
    status: 303,
    location: "https://billing.stripe.com/p/session/fake",
  });
  expect(new URLSearchParams(fake.requests.at(-1)?.body).get("return_url")).toBe(
    "https://example.test/premium",
  );
});

test.each([
  [481, "jpy"],
  [480, "usd"],
])("金額または通貨が違う Checkout は閉じる（%s %s）", async (amount, currency) => {
  await saveAccount();
  const { checkout, fake, events } = setup();
  fake.respondNext(
    Response.json({
      id: "cs_test_created",
      url: "https://checkout.stripe.com/c/pay/fake",
      amount_total: amount,
      currency,
    }),
    "/v1/checkout/sessions",
  );
  await expect(checkout()).resolves.toMatchObject({ status: 503, data: { code: "unavailable" } });
  expect(fake.requests.at(-1)).toMatchObject({
    method: "POST",
    path: "/v1/checkout/sessions/cs_test_created/expire",
  });
  expect(events).toHaveLength(0);
});
