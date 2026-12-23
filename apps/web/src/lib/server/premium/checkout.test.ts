import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import { fakeStripe } from "../../../../test/fake-stripe";
import { completeCheckout, openPortal, startCheckout } from "./checkout";
import { PREMIUM_GRACE_MS } from "./entitlement";
import { createStripe } from "./stripe";

const accountId = "checkout-account";
const customer = "cus_checkout";
const subscriptionId = "sub_checkout";
const sessionId = "cs_test_checkout";
const now = 100_000_000;
const end = 200_000_000;
const successUrl = "https://example.test/return?session={CHECKOUT_SESSION_ID}";
const cancelUrl = "https://example.test/premium";

function setup() {
  const fake = fakeStripe();
  fake.customers.set(customer, { id: customer, preferred_locales: ["ja"] });
  const stripe = createStripe({ secretKey: "sk_test_fake", fetch: fake.fetch });
  const context = {
    stripe,
    db: env.DB,
    accountId,
    now: () => now,
    config: {
      ok: true,
      secretKey: "sk_test_fake",
      webhookSecret: "whsec_fake",
      checkoutOpen: true,
      envName: "local",
      livemode: false,
      prices: { month: "price_month", year: "price_year" },
    } as const,
  };
  return {
    fake,
    start: (open = true, url = successUrl) =>
      startCheckout({
        ...context,
        config: { ...context.config, checkoutOpen: open },
        plan: "year",
        amount: 4800,
        currency: "jpy",
        successUrl: url,
        cancelUrl,
      }),
    complete: (id = sessionId) =>
      completeCheckout({
        ...context,
        config: { ...context.config, checkoutOpen: false },
        sessionId: id,
      }),
    portal: () =>
      openPortal({
        ...context,
        config: { ...context.config, checkoutOpen: false },
        returnUrl: cancelUrl,
      }),
  };
}

async function member(hasCustomer = false) {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    ...(hasCustomer
      ? [env.DB.prepare("INSERT INTO premium_customers VALUES (?, ?, 0)").bind(accountId, customer)]
      : []),
  ]);
}

function subscription(status = "active") {
  return {
    id: subscriptionId,
    customer,
    status,
    livemode: false,
    created: 1,
    metadata: { account_id: accountId, tetraboard_env: "local" },
    cancel_at_period_end: false,
    items: {
      data: [
        {
          current_period_start: now / 1000,
          current_period_end: end / 1000,
          price: { recurring: { interval: "month" } },
        },
      ],
    },
  };
}

afterEach(async () => {
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("受付が閉じているときとゲストを断り、資格があれば管理へ送る", async () => {
  const { fake, start } = setup();
  expect(await start(false)).toEqual({ kind: "closed" });
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId).run();
  expect(await start()).toEqual({ kind: "guest" });
  await env.DB.batch([
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    env.DB.prepare(
      "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES (?, ?, 'active', 'month', ?, ?, 0, 0)",
    ).bind(subscriptionId, accountId, now, end),
  ]);
  expect(await start()).toEqual({ kind: "manage" });
  expect(fake.requests).toHaveLength(0);
});

test.each(["active", "paused", "unpaid"])(
  "Stripe にだけ %s の契約があれば写して管理へ送る",
  async (status) => {
    const { fake, start } = setup();
    await member(true);
    fake.subscriptions.set(subscriptionId, subscription(status));
    expect(await start()).toEqual({ kind: "manage" });
    expect(
      await env.DB.prepare("SELECT status FROM premium_subscriptions WHERE subscription_id = ?")
        .bind(subscriptionId)
        .first("status"),
    ).toBe(status);
    expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET", "GET"]);
  },
);

test("同時に申し込んでも顧客を一つだけ作り、保存した顧客で Session を作る", async () => {
  const { fake, start } = setup();
  await member();
  await expect(start(true, cancelUrl)).rejects.toThrow("Session");
  const held = fake.holdNext();
  const first = start();
  await held.started;
  fake.respondNext(
    Response.json({ error: { code: "idempotency_key_in_use" } }, { status: 409 }),
    "/v1/customers",
  );
  let second;
  try {
    second = await start();
  } finally {
    held.release();
  }
  const redirect = { kind: "redirect", url: "https://checkout.stripe.com/c/pay/fake" };
  expect(second).toEqual(redirect);
  expect(await first).toEqual(redirect);
  expect([...fake.customers.keys()].filter((id) => id !== customer)).toHaveLength(1);
  const created = fake.requests.filter(({ path }) => path === "/v1/customers");
  expect(created.map(({ headers }) => headers.get("Idempotency-Key"))).toEqual([
    `tb-customer-local-${accountId}`,
    `tb-customer-local-${accountId}`,
    `tb-customer-local-${accountId}`,
  ]);
  const { results } = await env.DB.prepare(
    "SELECT stripe_customer_id FROM premium_customers WHERE account_id = ?",
  )
    .bind(accountId)
    .all<{ stripe_customer_id: string }>();
  expect(results).toHaveLength(1);
  expect(fake.customers.get(results[0]!.stripe_customer_id)).toMatchObject({
    preferred_locales: ["ja"],
  });
  const sessions = fake.requests.filter(({ path }) => path === "/v1/checkout/sessions");
  expect(sessions.map(({ body }) => Object.fromEntries(new URLSearchParams(body)))).toEqual(
    Array.from({ length: 2 }, () => ({
      mode: "subscription",
      customer: results[0]?.stripe_customer_id,
      client_reference_id: accountId,
      "line_items[0][price]": "price_year",
      "line_items[0][quantity]": "1",
      success_url: successUrl,
      cancel_url: cancelUrl,
      locale: "ja",
      "adaptive_pricing[enabled]": "false",
      expires_at: String(now / 1000 + 31 * 60),
      "metadata[account_id]": accountId,
      "metadata[tetraboard_env]": "local",
      "subscription_data[metadata][account_id]": accountId,
      "subscription_data[metadata][tetraboard_env]": "local",
      "custom_text[submit][message]":
        "解約するまで自動で更新します。解約は TetraBoard の設定からいつでもでき、払った期間の終わりまで使えます。途中で解約しても返金はしません。",
    })),
  );
});

test("戻りでは Session の本人と支払いを確かめ、受付を閉じていても資格を読む", async () => {
  const { fake, complete } = setup();
  await member(true);
  fake.subscriptions.set(subscriptionId, subscription());
  const session = {
    livemode: false,
    client_reference_id: accountId,
    customer: { id: customer },
    subscription: subscriptionId,
    status: "complete",
    payment_status: "paid",
  };
  expect(await complete("cs_test_../invalid")).toEqual({ kind: "invalid" });
  expect(await complete("cs_test_" + "a".repeat(256))).toEqual({ kind: "invalid" });
  expect(fake.requests).toHaveLength(0);
  fake.sessions.set(sessionId, { ...session, client_reference_id: "another" });
  expect(await complete()).toEqual({ kind: "invalid" });
  fake.sessions.set(sessionId, { ...session, customer: "cus_other" });
  expect(await complete()).toEqual({ kind: "invalid" });
  fake.sessions.set(sessionId, { ...session, status: "expired" });
  expect(await complete()).toEqual({ kind: "expired" });
  fake.sessions.set(sessionId, { ...session, status: "open" });
  expect(await complete()).toEqual({ kind: "pending" });
  fake.sessions.set(sessionId, { ...session, payment_status: "unpaid" });
  expect(await complete()).toEqual({ kind: "pending" });
  fake.sessions.set(sessionId, session);
  expect(await complete()).toEqual({ kind: "done", premiumUntil: end + PREMIUM_GRACE_MS });
});

test.each(["start", "portal"] as const)(
  "%s で顧客の言語に日本語がなければ一度だけ更新する",
  async (action) => {
    const { fake, [action]: open } = setup();
    await member(true);
    fake.customers.set(customer, { id: customer, preferred_locales: ["en"] });
    expect(await open()).toMatchObject({ kind: "redirect" });
    expect(fake.customers.get(customer)).toMatchObject({ preferred_locales: ["ja"] });
    expect(await open()).toMatchObject({ kind: "redirect" });
    expect(
      fake.requests
        .filter(({ path }) => path === `/v1/customers/${customer}`)
        .map(({ method }) => method),
    ).toEqual(["GET", "POST", "GET"]);
  },
);

test.each(["start", "portal"] as const)(
  "顧客の言語を更新できなくても %s を続ける",
  async (action) => {
    const { fake, [action]: open } = setup();
    await member(true);
    fake.customers.set(customer, { id: customer });
    const held = fake.holdNext();
    const result = open();
    await held.started;
    fake.respondNext(Response.json({}, { status: 500 }), `/v1/customers/${customer}`);
    held.release();
    expect(await result).toMatchObject({ kind: "redirect" });
    expect(fake.requests[1]).toMatchObject({ method: "POST", path: `/v1/customers/${customer}` });
    expect(fake.customers.get(customer)).toEqual({ id: customer });
  },
);

test("管理画面は顧客がいるときだけ開き、Stripe の URL を確かめる", async () => {
  const { fake, portal, start } = setup();
  expect(await portal()).toEqual({ kind: "none" });
  await member(true);
  expect(await portal()).toEqual({
    kind: "redirect",
    url: "https://billing.stripe.com/p/session/fake",
  });
  expect(fake.requests.map(({ path }) => path)).toEqual([
    `/v1/customers/${customer}`,
    "/v1/billing_portal/sessions",
  ]);
  expect(Object.fromEntries(new URLSearchParams(fake.requests[1]?.body))).toEqual({
    customer,
    return_url: cancelUrl,
  });
  fake.respondNext(Response.json({ url: "https://other.test/" }), "/v1/billing_portal/sessions");
  await expect(portal()).rejects.toMatchObject({ status: 502 });
  fake.respondNext(
    Response.json({ url: "http://checkout.stripe.com/", amount_total: 4800, currency: "jpy" }),
    "/v1/checkout/sessions",
  );
  await expect(start()).rejects.toMatchObject({ status: 502 });
});

async function savedCustomer() {
  return env.DB.prepare("SELECT stripe_customer_id FROM premium_customers WHERE account_id = ?")
    .bind(accountId)
    .first<string>("stripe_customer_id");
}

test("退会の途中で Stripe の顧客だけが消えた人は、別の冪等キーで作り直して申し込める", async () => {
  const { fake, start } = setup();
  await member(true);
  fake.customers.set(customer, { id: customer, deleted: true });
  expect(await start()).toMatchObject({ kind: "redirect" });
  const replaced = await savedCustomer();
  expect(replaced).not.toBe(customer);
  const created = fake.requests.filter(({ path }) => path === "/v1/customers");
  expect(created.map(({ headers }) => headers.get("Idempotency-Key"))).toEqual([
    `tb-customer-local-${accountId}-${customer}`,
  ]);
  expect(new URLSearchParams(created[0]?.body).getAll("preferred_locales[]")).toEqual(["ja"]);
  const session = fake.requests.find(({ path }) => path === "/v1/checkout/sessions");
  expect(new URLSearchParams(session?.body).get("customer")).toBe(replaced);
});

test("消えた顧客の作り直しが同時に 2 回来ても、顧客は 1 つだけ", async () => {
  const { fake, start } = setup();
  await member(true);
  fake.customers.set(customer, { id: customer, deleted: true });
  const results = await Promise.all([start(), start()]);
  expect(results.map(({ kind }) => kind)).toEqual(["redirect", "redirect"]);
  const replaced = await savedCustomer();
  expect([...fake.customers.keys()]).toEqual([customer, replaced]);
  const sessions = fake.requests.filter(({ path }) => path === "/v1/checkout/sessions");
  expect(sessions.map(({ body }) => new URLSearchParams(body).get("customer"))).toEqual([
    replaced,
    replaced,
  ]);
});

test.each([
  ["404", 404],
  ["500", 500],
])("顧客の確かめが %s で失敗したら、作り直さず行も置き換えない", async (_, status) => {
  const { fake, start, portal } = setup();
  await member(true);
  for (const open of [start, portal]) {
    fake.respondNext(
      Response.json({ error: { type: "api_error" } }, { status }),
      `/v1/customers/${customer}`,
    );
    await expect(open()).rejects.toMatchObject({ status });
  }
  expect(fake.requests.some(({ method }) => method === "POST")).toBe(false);
  expect(await savedCustomer()).toBe(customer);
});

test("顧客が消えていたら、作り直してから管理画面を開く", async () => {
  const { fake, portal } = setup();
  await member(true);
  fake.customers.set(customer, { id: customer, deleted: true });
  expect(await portal()).toMatchObject({ kind: "redirect" });
  const replaced = await savedCustomer();
  expect(replaced).not.toBe(customer);
  const opened = fake.requests.find(({ path }) => path === "/v1/billing_portal/sessions");
  expect(new URLSearchParams(opened?.body).get("customer")).toBe(replaced);
});
