import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips";
import { fakeStripe } from "../../../../test/fake-stripe";
import { isPremium, PREMIUM_GRACE_MS, readPremiumUntil } from "./entitlement";
import { handleStripeWebhook } from "./webhook";

const bindings = {
  DB: env.DB,
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_PRICE_MONTH: "price_month",
  STRIPE_PRICE_YEAR: "price_year",
};
const account = "webhook-account";
const customer = "cus_webhook";
const subscriptionId = "sub_webhook";
const nowSeconds = 100_000;
const now = nowSeconds * 1000;
const periodEnd = 200_000_000;

function subscription(
  overrides: {
    id?: string;
    status?: string;
    created?: number;
    envName?: string;
    interval?: string;
    cancel_at?: number | null;
    ended_at?: number;
  } = {},
) {
  return {
    id: subscriptionId,
    customer,
    livemode: false,
    metadata: {
      account_id: account,
      tetraboard_env: overrides.envName ?? "local",
    },
    status: "active",
    created: 1,
    cancel_at_period_end: false,
    cancel_at: null,
    latest_invoice: { id: "in_webhook" },
    ...overrides,
    items: {
      data: [
        {
          current_period_start: nowSeconds,
          current_period_end: periodEnd / 1000,
          price: { recurring: { interval: overrides.interval ?? "month" } },
        },
      ],
    },
  };
}

async function signed(body: string, t: number) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(bindings.STRIPE_WEBHOOK_SECRET),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(`${t}.${body}`));
  return Array.from(new Uint8Array(signature), (b) => b.toString(16).padStart(2, "0")).join("");
}

function event(
  type = "customer.subscription.updated",
  object: object = { id: subscriptionId },
  livemode = false,
) {
  return JSON.stringify({ type, livemode, data: { object } });
}

function setup(envName: "local" | "staging" = "local") {
  const fake = fakeStripe();
  fake.subscriptions.set(subscriptionId, subscription({ envName }));
  fake.invoices.set("in_webhook", {
    status: "paid",
    amount_paid: 100,
    payments: {
      data: [
        { status: "open", payment: { type: "payment_intent", payment_intent: "pi_open" } },
        {
          status: "paid",
          payment: { type: "payment_intent", payment_intent: { id: "pi_webhook" } },
        },
      ],
    },
  });
  async function send(
    body = event(),
    options: {
      timestamp?: number;
      stamp?: number;
      header?: (signature: string, timestamp: number) => string;
      missing?: boolean;
    } = {},
  ) {
    const t = options.timestamp ?? nowSeconds;
    const signature = await signed(body, t);
    const request = new Request("https://example.test/api/stripe/webhook", {
      method: "POST",
      body,
      headers: { "Stripe-Signature": options.header?.(signature, t) ?? `t=${t},v1=${signature}` },
    });
    return handleStripeWebhook({
      request,
      env: options.missing
        ? { DB: env.DB }
        : {
            ...bindings,
            DEPLOY_ENV: envName === "staging" ? envName : undefined,
          },
      fetch: fake.fetch,
      now: () => options.stamp ?? now,
    });
  }
  return { fake, send };
}

async function owner(addCustomer = true) {
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(account).run();
  if (addCustomer) {
    await env.DB.prepare("INSERT INTO premium_customers VALUES (?, ?, 0)")
      .bind(account, customer)
      .run();
  }
}

function row(id = subscriptionId) {
  return env.DB.prepare(
    "SELECT status, plan, cancel_at_period_end FROM premium_subscriptions WHERE subscription_id = ?",
  )
    .bind(id)
    .first();
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account).run();
});

test("設定、本文と署名を確かめてから Stripe と D1 に触れる", async () => {
  const { fake, send } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const trips = countD1Trips();
  const wrong = "0".repeat(64);
  const unknown = event("charge.refunded", { note: "日本語" });
  expect((await send("x".repeat(256 * 1024 + 1), { missing: true })).status).toBe(503);
  expect((await send("x".repeat(256 * 1024 + 1))).status).toBe(413);
  expect((await send("{")).status).toBe(400);
  expect((await send(event(), { header: (_, t) => `t=${t},v1=${wrong}` })).status).toBe(400);
  expect((await send(event(), { timestamp: nowSeconds - 301 })).status).toBe(400);
  expect((await send(event(), { timestamp: nowSeconds + 301 })).status).toBe(400);
  expect((await send(event(), { header: (sig, t) => `t=${t},v0=${sig}` })).status).toBe(400);
  expect((await send(event(undefined, undefined, true))).status).toBe(400);
  const response = await send(unknown, { header: (sig, t) => `t=${t},v1=${wrong},v1=${sig}` });
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ received: true });
  expect(fake.requests).toHaveLength(0);
  expect(trips()).toBe(0);
  expect(log).toHaveBeenCalledExactlyOnceWith({
    event: "premium_config_invalid",
    code: "livemode_mismatch",
  });
});

test("古い応答が遅れて届いても、新しい契約を残す", async () => {
  const { fake, send } = setup();
  await owner();
  const held = fake.holdNext();
  const first = send(event("customer.subscription.created"));
  await held.started;
  try {
    fake.subscriptions.set(subscriptionId, subscription({ interval: "year", status: "past_due" }));
    expect((await send(event(), { stamp: now + 1 })).status).toBe(200);
  } finally {
    held.release();
  }
  expect((await first).status).toBe(200);
  expect(await row()).toMatchObject({ plan: "year", status: "past_due" });
  expect((await send(event("customer.subscription.created"), { stamp: now + 2 })).status).toBe(200);
  expect(await row()).toMatchObject({ plan: "year", status: "past_due" });
});

test("Stripe の失敗では写しを変えず、再送で猶予と支払いの回復を写す", async () => {
  const { fake, send } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await owner();
  const failed = event("invoice.payment_failed", {
    parent: { subscription_details: { subscription: subscriptionId } },
  });
  fake.subscriptions.set(subscriptionId, subscription({ status: "past_due" }));
  fake.respondNext(Response.json({ error: { type: "api_error" } }, { status: 500 }));
  expect((await send(failed)).status).toBe(500);
  expect(await row()).toBeNull();
  expect(log).toHaveBeenCalledWith({
    event: "premium_webhook_failed",
    code: "invoice.payment_failed",
    status: 500,
  });
  expect((await send(failed)).status).toBe(200);
  expect(await row()).toMatchObject({ status: "past_due" });
  const until = await readPremiumUntil(env.DB, account);
  expect(until).toBe(now + PREMIUM_GRACE_MS);
  expect(isPremium(until, now + PREMIUM_GRACE_MS - 1)).toBe(true);
  expect(isPremium(until, now + PREMIUM_GRACE_MS)).toBe(false);
  fake.subscriptions.set(subscriptionId, subscription());
  expect((await send(event("invoice.paid", { subscription: subscriptionId }))).status).toBe(200);
  expect(await row()).toMatchObject({ status: "active" });
  expect(await readPremiumUntil(env.DB, account)).toBe(periodEnd + PREMIUM_GRACE_MS);
});

test("解約の予約と再開、期間の切り替え、解約を写し、返金イベントは読み飛ばす", async () => {
  const { fake, send } = setup();
  await owner();
  fake.subscriptions.set(
    subscriptionId,
    subscription({ cancel_at: periodEnd / 1000, interval: "year" }),
  );
  expect((await send()).status).toBe(200);
  expect(await row()).toMatchObject({ cancel_at_period_end: 1, plan: "year" });
  expect(await readPremiumUntil(env.DB, account)).toBe(periodEnd);
  fake.subscriptions.set(subscriptionId, subscription());
  expect((await send(event("customer.subscription.resumed"))).status).toBe(200);
  expect(await row()).toMatchObject({ cancel_at_period_end: 0, plan: "month" });
  fake.subscriptions.set(subscriptionId, subscription({ status: "canceled" }));
  expect((await send(event("charge.refunded"))).status).toBe(200);
  expect(await row()).toMatchObject({ status: "active" });
  expect((await send(event("customer.subscription.deleted"))).status).toBe(200);
  expect(await row()).toMatchObject({ status: "canceled" });
  expect(isPremium(await readPremiumUntil(env.DB, account), periodEnd)).toBe(false);
});

test("返金後に解約が失敗しても、再送で二重に返金せず重複契約を止める", async () => {
  const { fake, send } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await owner();
  fake.subscriptions.set("sub_earlier", subscription({ id: "sub_earlier" }));
  fake.respondNext(
    Response.json({ error: { type: "api_error" } }, { status: 500 }),
    "/v1/subscriptions/" + subscriptionId,
  );
  expect(
    (await send(event("checkout.session.completed", { subscription: "sub_earlier" }))).status,
  ).toBe(500);
  expect([...fake.refunds]).toEqual(["tb-refund-in_webhook-pi_webhook"]);
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "active" });
  expect(fake.subscriptions.get("sub_earlier")).toMatchObject({ status: "active" });
  expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(200);
  expect(await row()).toMatchObject({ status: "canceled" });
  const refunds = fake.requests.filter(({ path }) => path === "/v1/refunds");
  expect(refunds.map(({ headers, body }) => [headers.get("Idempotency-Key"), body])).toEqual([
    ["tb-refund-in_webhook-pi_webhook", "payment_intent=pi_webhook"],
    ["tb-refund-in_webhook-pi_webhook", "payment_intent=pi_webhook"],
  ]);
  expect(fake.refunds.size).toBe(1);
  expect(log).toHaveBeenCalledWith({
    event: "premium_duplicate_cancelled",
    subscription: subscriptionId,
    count: 1,
  });
});

test.each([
  ["past_due", "active", "sub_new", subscriptionId],
  ["unpaid", "paused", subscriptionId, "sub_new"],
] as const)(
  "古い %s と新しい %s から残す契約を選ぶ",
  async (oldStatus, newStatus, kept, cancelled) => {
    const { fake, send } = setup();
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await owner();
    fake.subscriptions.set(subscriptionId, subscription({ status: oldStatus }));
    fake.subscriptions.set(
      "sub_new",
      subscription({ id: "sub_new", status: newStatus, created: 2 }),
    );
    expect((await send()).status).toBe(200);
    expect(fake.subscriptions.get(kept)).toMatchObject({
      status: kept === subscriptionId ? oldStatus : newStatus,
    });
    expect(fake.subscriptions.get(cancelled)).toMatchObject({ status: "canceled" });
    expect(await row(cancelled)).toMatchObject({ status: "canceled" });
    expect(
      fake.requests.some(({ path }) => path.startsWith("/v1/invoices/") || path === "/v1/refunds"),
    ).toBe(false);
    expect(log).toHaveBeenCalledWith({
      event: "premium_duplicate_cancelled",
      subscription: cancelled,
      count: 0,
    });
  },
);

test("一覧の 2 ページ目にある支払い済みの契約を残す", async () => {
  const { fake, send } = setup();
  vi.spyOn(console, "error").mockImplementation(() => {});
  await owner();
  fake.subscriptions.set(subscriptionId, subscription({ status: "past_due" }));
  for (let index = 1; index < 100; index++) {
    const id = `sub_old${index}`;
    fake.subscriptions.set(id, subscription({ id, status: "canceled" }));
  }
  fake.subscriptions.set("sub_new", subscription({ id: "sub_new", created: 2 }));
  expect((await send()).status).toBe(200);
  expect(
    fake.requests
      .filter(({ path }) => path.startsWith("/v1/subscriptions?"))
      .map(({ path }) => path),
  ).toEqual([
    "/v1/subscriptions?customer=cus_webhook&status=all&limit=100",
    "/v1/subscriptions?customer=cus_webhook&status=all&limit=100&starting_after=sub_old99",
  ]);
  expect(fake.subscriptions.get("sub_new")).toMatchObject({ status: "active" });
  expect(await row()).toMatchObject({ status: "canceled" });
});

test("一覧が 5 ページで読み切れなければ契約を解約しない", async () => {
  const { fake, send } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await owner();
  for (let index = 1; index <= 500; index++) {
    const id = `sub_old${index}`;
    fake.subscriptions.set(id, subscription({ id, status: "canceled" }));
  }
  expect((await send()).status).toBe(500);
  expect(fake.requests.filter(({ path }) => path.startsWith("/v1/subscriptions?"))).toHaveLength(5);
  expect(fake.requests.every(({ method }) => method === "GET")).toBe(true);
  expect(log).toHaveBeenCalledWith({
    event: "premium_webhook_failed",
    code: "customer.subscription.updated",
    status: 502,
  });
});

test("手元の開発では顧客の行がなくても本人の有無を調べず、契約を片付けない", async () => {
  const { fake, send } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await owner(false);
  expect((await send()).status).toBe(200);
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account).run();
  expect((await send()).status).toBe(200);
  expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET"]);
  expect(log).not.toHaveBeenCalled();
});

test("顧客の行がなければ、退会した本人の契約だけを止めて返金する", async () => {
  const { fake, send } = setup("staging");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await owner();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account).run();
  fake.subscriptions.set(subscriptionId, subscription());
  expect((await send()).status).toBe(200);
  expect(fake.requests.map(({ method }) => method)).toEqual(["GET"]);
  await owner(false);
  fake.subscriptions.set(subscriptionId, subscription({ envName: "staging" }));
  expect((await send()).status).toBe(200);
  expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET"]);
  expect(log).toHaveBeenCalledWith({
    event: "premium_owner_missing",
    subscription: subscriptionId,
  });

  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account).run();
  fake.respondNext(Response.json({ error: { type: "api_error" } }, { status: 500 }), "/v1/refunds");
  expect((await send()).status).toBe(500);
  expect(fake.refunds.size).toBe(0);
  expect(fake.requests.some(({ method }) => method === "DELETE")).toBe(false);
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "active" });
  expect((await send()).status).toBe(200);
  expect((await send()).status).toBe(200);
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "canceled" });
  expect([...fake.refunds]).toEqual(["tb-refund-in_webhook-pi_webhook"]);
  expect(log).toHaveBeenCalledWith({
    event: "premium_orphan_cancelled",
    subscription: subscriptionId,
    count: 1,
  });
  expect(await row()).toBeNull();
});

test("退会で止めた契約の出来事が遅れて届いても、行を作らず返金もしない", async () => {
  const { fake, send } = setup("staging");
  await owner();
  // 退会では、Stripe の顧客を消して契約を止めてから、D1 の行を消す。
  fake.subscriptions.set(
    subscriptionId,
    subscription({ envName: "staging", status: "canceled", ended_at: nowSeconds }),
  );
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(account).run();
  for (const body of [
    event("customer.subscription.deleted"),
    event("invoice.paid", { parent: { subscription_details: { subscription: subscriptionId } } }),
    event("checkout.session.completed", { subscription: subscriptionId }),
  ]) {
    expect((await send(body)).status).toBe(200);
  }
  expect(fake.requests.map(({ method }) => method)).toEqual(["GET", "GET", "GET"]);
  expect(fake.refunds.size).toBe(0);
  expect(await row()).toBeNull();
  expect(
    await env.DB.prepare("SELECT 1 FROM premium_customers WHERE stripe_customer_id = ?")
      .bind(customer)
      .first(),
  ).toBeNull();
});

test("契約のスケジュールの出来事では本文の予約内容を使わず、参照先の契約を取り直す", async () => {
  const { fake, send } = setup();
  await owner();
  for (const [type, reference] of [
    ["subscription_schedule.created", { subscription: subscriptionId }],
    ["subscription_schedule.updated", { subscription: subscriptionId }],
    [
      "subscription_schedule.released",
      { subscription: null, released_subscription: subscriptionId },
    ],
    ["subscription_schedule.canceled", { subscription: subscriptionId }],
    ["subscription_schedule.completed", { subscription: subscriptionId }],
    ["subscription_schedule.aborted", { subscription: subscriptionId }],
  ] as const) {
    const before = fake.requests.length;
    expect((await send(event(type, reference))).status).toBe(200);
    expect(fake.requests[before]?.path).toBe(`/v1/subscriptions/${subscriptionId}`);
  }
  const before = fake.requests.length;
  expect((await send(event("subscription_schedule.released", {}))).status).toBe(200);
  expect(fake.requests).toHaveLength(before);
});
