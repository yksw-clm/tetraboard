import { afterEach, expect, test, vi } from "vitest";
import { fakeStripe } from "../../../../test/fake-stripe";
import { createStripe, StripeApiError } from "./stripe";

afterEach(() => vi.restoreAllMocks());

test("版と認証を付け、フォームと問い合わせを組み立てる", async () => {
  const fake = fakeStripe();
  const stripe = createStripe({ secretKey: "sk_test_fake", fetch: fake.fetch });
  fake.respondNext(Response.json({ id: "cs_fake" }));
  expect(
    await stripe.post(
      "/v1/checkout/sessions",
      {
        a: { b: [{ c: "a & b" }] },
        expand: ["customer", "subscription"],
      },
      { idempotencyKey: "checkout-fake" },
    ),
  ).toEqual({ id: "cs_fake" });
  const post = fake.requests[0]!;
  expect(post.method).toBe("POST");
  expect(post.headers.get("Authorization")).toBe("Bearer sk_test_fake");
  expect(post.headers.get("Stripe-Version")).toBe("2026-12-16.endive");
  expect(post.headers.get("Content-Type")).toBe("application/x-www-form-urlencoded");
  expect(post.headers.get("Idempotency-Key")).toBe("checkout-fake");
  expect([...new URLSearchParams(post.body)]).toEqual([
    ["a[b][0][c]", "a & b"],
    ["expand[]", "customer"],
    ["expand[]", "subscription"],
  ]);

  fake.customers.set("cus_fake", { id: "cus_fake" });
  await stripe.get("/v1/customers/cus_fake", { expand: ["subscriptions"] });
  expect(fake.requests[1]).toMatchObject({
    method: "GET",
    path: "/v1/customers/cus_fake?expand%5B%5D=subscriptions",
    body: "",
  });
  fake.respondNext(Response.json({ id: "sub_fake" }));
  await stripe.del("/v1/subscriptions/sub_fake", { prorate: false });
  expect(fake.requests[2]).toMatchObject({ method: "DELETE", body: "prorate=false" });
  expect(fake.requests[2]?.headers.has("Idempotency-Key")).toBe(false);
});

test("待つ時間の合計の上限を過ぎたら送らずに失敗する", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const send = vi.fn<typeof fetch>(async (_input, init) => {
    init?.signal?.throwIfAborted();
    return Response.json({});
  });
  const stripe = createStripe({
    secretKey: "sk_test_fake",
    fetch: send,
    deadline: AbortSignal.abort(),
  });
  await expect(stripe.get("/v1/subscriptions/sub_fake")).rejects.toMatchObject({ status: 0 });
});

test("Stripe のエラー本文や通信エラーの内容を残さない", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const fake = fakeStripe();
  const stripe = createStripe({ secretKey: "sk_test_fake", fetch: fake.fetch });
  fake.respondNext(
    Response.json(
      {
        error: {
          message: "非公開の情報",
          type: "invalid_request_error",
          code: "resource_missing",
          request_id: "req_fake",
        },
      },
      { status: 404 },
    ),
  );
  const error = await stripe.get("/v1/customers/cus_fake").catch((cause: unknown) => cause);
  expect(error).toBeInstanceOf(StripeApiError);
  expect(error).toMatchObject({
    status: 404,
    type: "invalid_request_error",
    code: "resource_missing",
    message: "",
  });
  expect(error).not.toHaveProperty("request_id");

  const offline = createStripe({
    secretKey: "sk_test_fake",
    fetch: async () => {
      throw new Error("非公開の情報");
    },
  });
  await expect(offline.get("/v1/customers/cus_fake")).rejects.toMatchObject({
    status: 0,
    message: "",
  });
  expect(log.mock.calls).toEqual([
    [{ event: "premium_stripe_failed", status: 404 }],
    [{ event: "premium_stripe_failed", status: 0 }],
  ]);
});
