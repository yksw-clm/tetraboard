import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { fakeStripe } from "../../../../test/fake-stripe";
import { actions as premiumActions } from "../../../routes/(app)/premium/+page.server";
import { actions, load } from "../../../routes/(app)/settings/(tabs)/account/+page.server";
import { getAccount } from "../account/account";
import type { Session } from "../account/session";

vi.mock("#lib/premium/perks.ts", async (importOriginal) => {
  const { premiumPerks } = await importOriginal<typeof import("#lib/premium/perks.ts")>();
  return { premiumPerks: premiumPerks.map((perk, index) => ({ ...perk, ready: index === 0 })) };
});

const accountId = "premium-portal-account";
const member: Session = { accountId, tokenHash: "test-session", suspension: null };
const suspended: Session = {
  accountId,
  tokenHash: "test-session",
  suspension: { reason: "spam", endsAt: null },
};
const renewsAt = Date.now() + 60_000;
const stripePortal = { status: 303, location: "https://billing.stripe.com/p/session/fake" };

function setup({ open = false, configured = true, allowed = true } = {}) {
  const fake = fakeStripe();
  fake.customers.set("cus_portal", { id: "cus_portal", preferred_locales: ["ja"] });
  vi.stubGlobal("fetch", fake.fetch);
  const limit = vi.fn<RateLimit["limit"]>(async () => ({ success: allowed }));
  const testEnv = {
    ...env,
    DEPLOY_ENV: undefined,
    PREMIUM_CHECKOUT: open ? "open" : "closed",
    STRIPE_SECRET_KEY: configured ? "sk_test_fake" : undefined,
    STRIPE_WEBHOOK_SECRET: configured ? "whsec_fake" : undefined,
    STRIPE_PRICE_MONTH: configured ? "price_month" : undefined,
    STRIPE_PRICE_YEAR: configured ? "price_year" : undefined,
    PREMIUM_RATE_LIMITER: { limit },
  };
  return {
    fake,
    limit,
    settings: (session: Session | null) =>
      withEnv(testEnv, () =>
        load({
          locals: { session },
          parent: async () => ({
            account: await getAccount(env.DB, session),
            availableProviders: [],
            bell: { unread: false },
            suspension: session?.suspension ?? null,
          }),
        } as unknown as Parameters<typeof load>[0]),
      ),
    portal: (session: Session | null = member) =>
      withEnv(testEnv, () =>
        actions.portal({
          url: new URL("https://example.test/settings/account?/portal"),
          locals: { session },
        } as Parameters<typeof actions.portal>[0]),
      ),
    checkout: (session: Session) =>
      withEnv(testEnv, () => {
        const url = new URL("https://example.test/premium?/checkout");
        const request = new Request(url, {
          method: "POST",
          body: new URLSearchParams({ plan: "month" }),
        });
        return premiumActions.checkout({ url, request, locals: { session } } as Parameters<
          typeof premiumActions.checkout
        >[0]);
      }),
  };
}

async function saveCustomer() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO account_identities VALUES ('google', ?, ?, 0)").bind(
      accountId,
      accountId,
    ),
    env.DB.prepare("INSERT INTO premium_customers VALUES (?, 'cus_portal', 0)").bind(accountId),
    env.DB.prepare(
      "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES ('sub_portal', ?, 'active', 'month', 0, ?, 0, 0)",
    ).bind(accountId, renewsAt),
  ]);
}

afterEach(async () => {
  vi.unstubAllGlobals();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("受付を閉じていても設定に契約が出て Stripe のポータルへ移動できる", async () => {
  await saveCustomer();
  const { settings, portal, fake, limit } = setup();
  await expect(settings(member)).resolves.toMatchObject({
    premiumSummary: {
      kind: "active",
      plan: "month",
      renewsAt,
      scheduledPlan: null,
      trialing: false,
    },
    portalAvailable: true,
    offered: false,
    suspended: false,
  });
  await expect(portal()).rejects.toMatchObject(stripePortal);
  expect(limit).toHaveBeenCalledExactlyOnceWith({ key: `premium:${accountId}` });
  expect(fake.requests.map(({ method, path }) => `${method} ${path}`)).toEqual([
    "GET /v1/customers/cus_portal",
    "POST /v1/billing_portal/sessions",
  ]);
  const body = new URLSearchParams(fake.requests[1]?.body);
  expect(body.get("customer")).toBe("cus_portal");
  expect(body.get("return_url")).toBe("https://example.test/settings/account");
});

test("利用停止中も契約を見てポータルへ移動できるが、新しい申し込みは断る", async () => {
  await saveCustomer();
  await env.DB.prepare("INSERT INTO account_suspensions VALUES (?, 'spam', 0, NULL, 'admin')")
    .bind(accountId)
    .run();
  const { settings, portal, checkout, fake } = setup({ open: true });
  await expect(settings(suspended)).resolves.toMatchObject({
    premiumSummary: { kind: "active" },
    offered: true,
    suspended: true,
  });
  await expect(portal(suspended)).rejects.toMatchObject(stripePortal);
  await expect(checkout(suspended)).resolves.toMatchObject({
    status: 403,
    data: { code: "account_suspended" },
  });
  expect(fake.requests.map(({ path }) => path)).toEqual([
    "/v1/customers/cus_portal",
    "/v1/billing_portal/sessions",
  ]);
});

test("顧客なしと設定なしは 404、未ログインはログイン画面へ送る", async () => {
  const { settings, portal, fake } = setup();
  await expect(settings(null)).resolves.toMatchObject({ premiumSummary: null, offered: false });
  await expect(setup({ open: true }).settings(null)).resolves.toMatchObject({ offered: true });
  await expect(portal(null)).rejects.toMatchObject({
    status: 303,
    location: "/login?returnTo=%2Fsettings%2Faccount",
  });
  await expect(portal()).rejects.toMatchObject({ status: 404 });
  expect(fake.requests).toHaveLength(0);

  await saveCustomer();
  const unconfigured = setup({ configured: false });
  await expect(unconfigured.portal()).rejects.toMatchObject({ status: 404 });
  expect(unconfigured.fake.requests).toHaveLength(0);
});

test("回数超過は 429、Stripe の失敗は 502", async () => {
  await saveCustomer();
  const limited = setup({ allowed: false });
  await expect(limited.portal()).resolves.toMatchObject({ status: 429 });
  expect(limited.fake.requests).toHaveLength(0);

  const { portal, fake } = setup();
  fake.respondNext(Response.json({}, { status: 500 }), "/v1/billing_portal/sessions");
  await expect(portal()).resolves.toMatchObject({ status: 502 });
});
