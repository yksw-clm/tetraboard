import { env, withEnv } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { fakeStripe } from "../../../../test/fake-stripe";
import { DELETE } from "../../../routes/api/account/+server";
import { completeLogin } from "../auth/login";
import { resolveSession } from "../account/session";

const url = new URL("https://example.com/api/account");
const customer = "cus_deletion";
const subscriptionId = "sub_deletion";
const stripeEnv = {
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_PRICE_MONTH: "price_month",
  STRIPE_PRICE_YEAR: "price_year",
};

function setup({ configured = true } = {}) {
  const fake = fakeStripe();
  vi.stubGlobal("fetch", fake.fetch);
  const testEnv = {
    ...env,
    DEPLOY_ENV: undefined,
    STRIPE_SECRET_KEY: undefined,
    STRIPE_WEBHOOK_SECRET: undefined,
    STRIPE_PRICE_MONTH: undefined,
    STRIPE_PRICE_YEAR: undefined,
    ...(configured ? stripeEnv : {}),
  };
  return {
    fake,
    remove: (cookie: string): Promise<Response> =>
      withEnv(testEnv, async () => {
        const request = new Request(url, {
          method: "DELETE",
          headers: { Origin: url.origin, Cookie: cookie, "Content-Type": "application/json" },
          body: JSON.stringify({ confirm: "退会する" }),
        });
        const { session } = await resolveSession(env.DB, request, Date.now());
        return DELETE({ request, url, locals: { session } } as Parameters<typeof DELETE>[0]);
      }) as Promise<Response>,
  };
}

async function login(subject: string) {
  const result = await completeLogin({
    db: env.DB,
    request: new Request(url),
    session: null,
    token: undefined,
    provider: "google",
    subject,
    returnTo: "/",
    now: Date.now(),
  });
  const cookie = result.cookies[0]!.split(";")[0]!;
  const request = new Request(url, { headers: { Cookie: cookie } });
  const { session } = await resolveSession(env.DB, request, Date.now());
  return { cookie, accountId: session!.accountId };
}

function subscription(status: string) {
  return {
    id: subscriptionId,
    customer,
    status,
    livemode: false,
    metadata: { tetraboard_env: "local" },
  };
}

async function member(subject: string, status: string | null = "active") {
  const { cookie, accountId } = await login(subject);
  await env.DB.prepare("INSERT INTO premium_customers VALUES (?, ?, 0)")
    .bind(accountId, customer)
    .run();
  return { cookie, accountId, status };
}

function prepareStripe(fake: ReturnType<typeof fakeStripe>, status: string | null) {
  fake.customers.set(customer, { id: customer });
  if (status) fake.subscriptions.set(subscriptionId, subscription(status));
}

async function exists(accountId: string) {
  return Boolean(
    await env.DB.prepare("SELECT 1 FROM accounts WHERE id = ?").bind(accountId).first(),
  );
}

function stripeCalls(fake: ReturnType<typeof fakeStripe>) {
  return fake.requests.map(({ method, path }) => `${method} ${path.replace(/\?.*/, "")}`);
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

test("契約のない人は Stripe を呼ばずに退会し、Stripe の設定がなくても退会できる", async () => {
  const { fake, remove } = setup({ configured: false });
  const { cookie, accountId } = await login("premium-deletion-none");
  expect((await remove(cookie)).status).toBe(204);
  expect(fake.requests).toEqual([]);
  expect(await exists(accountId)).toBe(false);
});

test.each([
  ["契約中", "active"],
  ["支払い待ち", "past_due"],
  ["昔だけ契約していた", "canceled"],
  ["申し込みを始めただけ", null],
] as const)("%sの人は、先に Stripe の顧客を消してから退会し、返金しない", async (_, status) => {
  const { fake, remove } = setup();
  const { cookie, accountId } = await member(`premium-deletion-${status}`, status);
  prepareStripe(fake, status);
  expect((await remove(cookie)).status).toBe(204);
  expect(stripeCalls(fake)).toEqual([
    "GET /v1/checkout/sessions",
    `DELETE /v1/customers/${customer}`,
  ]);
  expect(fake.customers.get(customer)).toEqual({ id: customer, deleted: true });
  const after = fake.subscriptions.get(subscriptionId) as { status?: string } | undefined;
  expect(after?.status).toBe(status ? "canceled" : undefined);
  expect(fake.refunds.size).toBe(0);
  expect(await exists(accountId)).toBe(false);
  expect(
    await env.DB.prepare("SELECT 1 FROM premium_customers WHERE account_id = ?")
      .bind(accountId)
      .first(),
  ).toBeNull();
});

test("申し込みの途中で退会したら、開いたままの Checkout を閉じる", async () => {
  const { fake, remove } = setup();
  const { cookie } = await member("premium-deletion-checkout", null);
  prepareStripe(fake, null);
  fake.sessions.set("cs_test_open", { id: "cs_test_open", customer, status: "open" });
  fake.sessions.set("cs_test_done", { id: "cs_test_done", customer, status: "complete" });
  expect((await remove(cookie)).status).toBe(204);
  expect(stripeCalls(fake)).toEqual([
    "GET /v1/checkout/sessions",
    "POST /v1/checkout/sessions/cs_test_open/expire",
    `DELETE /v1/customers/${customer}`,
  ]);
  expect(fake.sessions.get("cs_test_open")).toMatchObject({ status: "expired" });
});

test("Stripe にもう顧客がいなければ、止まっているとみなして退会する", async () => {
  const { fake, remove } = setup();
  const { cookie, accountId } = await member("premium-deletion-gone");
  expect((await remove(cookie)).status).toBe(204);
  expect(stripeCalls(fake)).toEqual([
    "GET /v1/checkout/sessions",
    `DELETE /v1/customers/${customer}`,
  ]);
  expect(await exists(accountId)).toBe(false);
});

test("Stripe の顧客を消せないときや設定がないときは退会を断り、あとで押し直せば退会できる", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const { cookie, accountId } = await member("premium-deletion-failed");

  const unconfigured = setup({ configured: false });
  prepareStripe(unconfigured.fake, "active");
  const refused = await unconfigured.remove(cookie);
  expect(refused.status).toBe(503);
  expect(await refused.json()).toEqual({ error: { code: "premium_unavailable" } });
  expect(unconfigured.fake.requests).toEqual([]);

  const { fake, remove } = setup();
  prepareStripe(fake, "active");
  fake.respondNext(
    Response.json({ error: { type: "api_error" } }, { status: 500 }),
    `/v1/customers/${customer}`,
  );
  expect((await remove(cookie)).status).toBe(503);
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "active" });
  expect(await exists(accountId)).toBe(true);
  expect(log).toHaveBeenCalledWith({ event: "premium_deletion_refused", code: "missing" });
  expect(log).toHaveBeenCalledWith({ event: "premium_deletion_refused", status: 500 });

  expect((await remove(cookie)).status).toBe(204);
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "canceled" });
  expect(fake.refunds.size).toBe(0);
  expect(await exists(accountId)).toBe(false);
});

test("Stripe では顧客が消えたのに応答が届かなかったら断り、押し直すと退会する", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { fake, remove } = setup();
  const { cookie, accountId } = await member("premium-deletion-lost");
  prepareStripe(fake, "active");
  // Stripe では消えたが、応答は失敗として届いた場合。
  fake.customers.set(customer, { id: customer, deleted: true });
  fake.respondNext(
    Response.json({ error: { type: "api_error" } }, { status: 500 }),
    `/v1/customers/${customer}`,
  );
  expect((await remove(cookie)).status).toBe(503);
  expect(await exists(accountId)).toBe(true);
  expect((await remove(cookie)).status).toBe(204);
  expect(fake.refunds.size).toBe(0);
  expect(await exists(accountId)).toBe(false);
});

test("Stripe を止めたあとに D1 の退会が失敗しても、押し直せば最後まで進める", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const { fake, remove } = setup();
  const { cookie, accountId } = await member("premium-deletion-d1");
  prepareStripe(fake, "active");
  await env.DB.prepare(`
    CREATE TRIGGER reject_premium_deletion BEFORE DELETE ON accounts
    BEGIN SELECT RAISE(ABORT, 'test deletion failure'); END
  `).run();
  try {
    await expect(remove(cookie)).rejects.toThrow("test deletion failure");
  } finally {
    await env.DB.prepare("DROP TRIGGER reject_premium_deletion").run();
  }
  expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "canceled" });
  expect(await exists(accountId)).toBe(true);

  expect((await remove(cookie)).status).toBe(204);
  expect(stripeCalls(fake).filter((call) => call.startsWith("DELETE"))).toEqual([
    `DELETE /v1/customers/${customer}`,
    `DELETE /v1/customers/${customer}`,
  ]);
  expect(fake.refunds.size).toBe(0);
  expect(await exists(accountId)).toBe(false);
});

test("二度押しでは片方だけが退会し、もう片方はセッションがないとして断る", async () => {
  const { fake, remove } = setup();
  const { cookie, accountId } = await member("premium-deletion-twice");
  prepareStripe(fake, "active");
  const statuses = (await Promise.all([remove(cookie), remove(cookie)])).map((r) => r.status);
  expect(statuses.toSorted()).toEqual([204, 401]);
  expect(fake.refunds.size).toBe(0);
  expect(await exists(accountId)).toBe(false);
});

test("ルームの席にいるときは、Stripe を呼ばずに退会を断る", async () => {
  const { fake, remove } = setup();
  const { cookie, accountId } = await member("premium-deletion-seated");
  prepareStripe(fake, "active");
  await env.DB.prepare(
    "INSERT INTO open_room_seats (room_id, account_id) VALUES ('premium-deletion-room', ?)",
  )
    .bind(accountId)
    .run();
  try {
    expect((await remove(cookie)).status).toBe(409);
    expect(fake.requests).toEqual([]);
    expect(fake.subscriptions.get(subscriptionId)).toMatchObject({ status: "active" });
  } finally {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM open_room_seats WHERE account_id = ?").bind(accountId),
      env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId),
    ]);
  }
});
