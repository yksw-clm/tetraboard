import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { fakeStripe } from "../../../../test/fake-stripe";
import { createStripe } from "./stripe";
import { parseSubscription, syncSubscription } from "./subscription";

const subscriptionId = "sub_fake";
const customer = "cus_fake";
const accountId = "premium-sync";
const config = {
  envName: "local",
  livemode: false,
  prices: { month: "price_month", year: "price_year" },
} as const;

function fixture(interval = "month") {
  return {
    id: subscriptionId,
    customer,
    status: "active",
    livemode: false,
    created: 1,
    metadata: { account_id: "metadata-account", tetraboard_env: "local" },
    cancel_at_period_end: false,
    cancel_at: null,
    items: {
      data: [
        { current_period_start: 2, current_period_end: 3, price: { recurring: { interval } } },
      ],
    },
  };
}

function setup() {
  const fake = fakeStripe();
  const stripe = createStripe({ secretKey: "sk_test_fake", fetch: fake.fetch });
  fake.subscriptions.set(subscriptionId, fixture());
  return {
    fake,
    sync: (stamp = 10, id = subscriptionId) =>
      syncSubscription({ stripe, db: env.DB, config, subscriptionId: id, now: () => stamp }),
  };
}

async function addOwner() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO premium_customers VALUES (?, ?, 0)").bind(accountId, customer),
  ]);
}

async function rows() {
  return (await env.DB.prepare("SELECT * FROM premium_subscriptions").all()).results;
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("項目の期間と拡張された顧客を読み、不正なデータを断る", () => {
  expect(parseSubscription({ ...fixture(), customer: { id: customer } })).toEqual({
    id: subscriptionId,
    customer,
    status: "active",
    livemode: false,
    metadata: fixture().metadata,
    plan: "month",
    currentPeriodStart: 2000,
    currentPeriodEnd: 3000,
    cancelAtPeriodEnd: false,
    endedAt: null,
    created: 1,
  });
  expect(parseSubscription({ ...fixture(), status: "canceled", ended_at: 2 })).toMatchObject({
    endedAt: 2000,
  });
  expect(parseSubscription({ ...fixture(), ended_at: "2" })).toBeNull();
  expect(parseSubscription({ ...fixture(), items: { data: [] } })).toBeNull();
  expect(parseSubscription(fixture("week"))).toBeNull();
});

test("顧客の行がなければ書かず、印とモードを確かめる", async () => {
  const { fake, sync } = setup();
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(await sync(0, "sub_../invalid")).toEqual({ kind: "rejected" });
  expect(fake.requests).toHaveLength(0);
  expect(await sync()).toMatchObject({ kind: "no_owner", subscription: { id: subscriptionId } });
  await addOwner();
  fake.subscriptions.set(subscriptionId, { ...fixture(), metadata: {} });
  expect(await sync()).toEqual({ kind: "foreign" });
  fake.subscriptions.set(subscriptionId, { ...fixture(), metadata: { tetraboard_env: "staging" } });
  expect(await sync()).toEqual({ kind: "foreign" });
  fake.subscriptions.set(subscriptionId, { ...fixture(), livemode: true });
  expect(await sync()).toEqual({ kind: "rejected" });
  fake.subscriptions.set(subscriptionId, fixture("week"));
  expect(await sync()).toEqual({ kind: "rejected" });
  expect(log.mock.calls).toEqual([
    [{ event: "premium_config_invalid", code: "livemode_mismatch" }],
    [{ event: "premium_config_invalid", code: "unknown_plan" }],
  ]);
  expect(await rows()).toEqual([]);
});

test("同じ時刻の書き込みは同じ行を残し、年への切り替えと解約も写す", async () => {
  const { fake, sync } = setup();
  await addOwner();
  expect(await sync()).toMatchObject({ kind: "written", accountId });
  const first = await rows();
  expect(first).toEqual([
    {
      subscription_id: subscriptionId,
      account_id: accountId,
      status: "active",
      plan: "month",
      current_period_start: 2000,
      current_period_end: 3000,
      cancel_at_period_end: 0,
      updated_at: 10,
      scheduled_plan: null,
      ended_at: null,
    },
  ]);
  expect(await sync()).toMatchObject({ kind: "written", accountId });
  expect(await rows()).toEqual(first);
  fake.subscriptions.set(subscriptionId, { ...fixture("year"), cancel_at: 3 });
  await sync(20);
  expect(await rows()).toMatchObject([{ plan: "year", cancel_at_period_end: 1 }]);
  fake.subscriptions.set(subscriptionId, { ...fixture("year"), cancel_at: 100 });
  await sync(25);
  expect(await rows()).toMatchObject([{ cancel_at_period_end: 0 }]);
  fake.subscriptions.set(subscriptionId, { ...fixture("year"), status: "canceled" });
  await sync(30);
  expect(await rows()).toMatchObject([{ status: "canceled", updated_at: 30, ended_at: null }]);
});

test("期間の途中で終わった時刻を写し、出来事の順番が前後しても消さない", async () => {
  const { fake, sync } = setup();
  await addOwner();
  await sync(10);
  const held = fake.holdNext();
  const older = sync(20);
  await held.started;
  try {
    fake.subscriptions.set(subscriptionId, { ...fixture(), status: "canceled", ended_at: 2 });
    expect(await sync(30)).toMatchObject({ kind: "written", accountId });
  } finally {
    held.release();
  }
  expect(await older).toMatchObject({ kind: "stale", accountId });
  expect(await rows()).toMatchObject([{ status: "canceled", ended_at: 2000, updated_at: 30 }]);
  fake.subscriptions.set(subscriptionId, { ...fixture(), status: "canceled" });
  await sync(40);
  expect(await rows()).toMatchObject([{ status: "canceled", ended_at: 2000, updated_at: 40 }]);
});

test("先に取りに行った古い内容があとで届いても上書きしない", async () => {
  const { fake, sync } = setup();
  await addOwner();
  const held = fake.holdNext();
  const older = sync(10);
  await held.started;
  try {
    fake.subscriptions.set(subscriptionId, fixture("year"));
    expect(await sync(20)).toMatchObject({ kind: "written", accountId });
  } finally {
    held.release();
  }
  expect(await older).toMatchObject({ kind: "stale", accountId });
  expect(await rows()).toMatchObject([{ plan: "year", updated_at: 20 }]);
});

test("次の段の Price を照合し、同じプランや予約なしなら予約の写しを消す", async () => {
  await addOwner();
  const { fake, sync } = setup();
  const schedule = "sub_sched_fake";
  fake.subscriptions.set(subscriptionId, { ...fixture("year"), schedule });
  for (const [price, scheduled_plan] of [
    ["price_month", "month"],
    ["price_unknown", "unknown"],
    ["price_year", null],
  ] as const) {
    fake.schedules.set(schedule, {
      phases: [
        { start_date: 12, items: [{ price: "price_year" }] },
        { start_date: 1, items: [{ price: "price_year" }] },
        { start_date: 3, items: [{ price: { id: price } }] },
      ],
    });
    await sync();
    expect(await rows()).toMatchObject([{ scheduled_plan }]);
  }
  fake.schedules.set(schedule, { phases: [] });
  await sync();
  expect(await rows()).toMatchObject([{ scheduled_plan: "unknown" }]);
  expect(
    fake.requests
      .map(({ path }) => path)
      .filter((path) => path.includes("/subscription_schedules/")),
  ).toHaveLength(4);
  fake.subscriptions.set(subscriptionId, { ...fixture("year"), schedule: null });
  await sync();
  expect(await rows()).toMatchObject([{ scheduled_plan: null }]);
});
