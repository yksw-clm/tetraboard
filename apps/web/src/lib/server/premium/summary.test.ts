import { env } from "cloudflare:workers";
import { afterEach, expect, test } from "vitest";
import { PREMIUM_GRACE_MS } from "./entitlement";
import { readPremiumSummary } from "./summary";

const accountId = "premium-summary-account";
const start = 100;
const end = 200;
const fixBy = start + PREMIUM_GRACE_MS;
const read = (now = fixBy - 1) => readPremiumSummary(env.DB, accountId, now);

async function customer() {
  await env.DB.batch([
    env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId),
    env.DB.prepare("INSERT INTO premium_customers VALUES (?, 'cus_summary', 0)").bind(accountId),
  ]);
}

function subscription(status: string, periodEnd = end, cancel = 0, endedAt: number | null = null) {
  return env.DB.prepare(
    "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at, ended_at) VALUES (?, ?, ?, 'year', ?, ?, ?, 0, ?)",
  ).bind(`sub_${status}${periodEnd}`, accountId, status, start, periodEnd, cancel, endedAt);
}

function remove(status: string) {
  return env.DB.prepare(
    "DELETE FROM premium_subscriptions WHERE account_id = ? AND status = ?",
  ).bind(accountId, status);
}

afterEach(async () => {
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test("顧客だけでは欄を出さない", async () => {
  expect(await read()).toBeNull();
  await customer();
  expect(await read()).toBeNull();
});

test.each([
  [
    "active",
    0,
    { kind: "active", plan: "year", renewsAt: end, scheduledPlan: null, trialing: false },
  ],
  [
    "trialing",
    0,
    { kind: "active", plan: "year", renewsAt: end, scheduledPlan: null, trialing: true },
  ],
  ["active", 1, { kind: "canceling", plan: "year", endsAt: end }],
  ["past_due", 0, { kind: "past_due", plan: "year", fixBy: start + PREMIUM_GRACE_MS }],
  ["unpaid", 0, { kind: "unpaid", plan: "year" }],
  ["paused", 0, { kind: "unpaid", plan: "year" }],
  ["canceled", 0, { kind: "ended", endedAt: end }],
  ["incomplete", 0, null],
  ["incomplete_expired", 0, null],
] as const)("%s（解約予約 %s）の契約を読む", async (status, cancel, expected) => {
  await customer();
  await subscription(status, end, cancel).run();
  expect(await read()).toEqual(expected);
});

test("払い済み、支払い待ち、支払い停止、終了の順で、同じ区分では期間末が新しい契約を読む", async () => {
  await customer();
  await env.DB.batch([
    subscription("active", 201),
    subscription("trialing", 202),
    subscription("past_due", 300),
    subscription("unpaid", 400),
    subscription("canceled", 500),
    subscription("incomplete", 600),
  ]);
  expect(await read()).toEqual({
    kind: "active",
    plan: "year",
    renewsAt: 202,
    scheduledPlan: null,
    trialing: true,
  });
  await env.DB.batch([remove("active"), remove("trialing")]);
  expect(await read()).toMatchObject({ kind: "past_due" });
  await remove("past_due").run();
  expect(await read()).toMatchObject({ kind: "unpaid" });
  await remove("unpaid").run();
  expect(await read()).toEqual({ kind: "ended", endedAt: 500 });
});

test("終わった日は契約が終わった時刻で、期間の終わりで終わった契約と古い行は期間の終わり", async () => {
  await customer();
  await subscription("canceled", end, 0, 150).run();
  expect(await read()).toEqual({ kind: "ended", endedAt: 150 });
  await remove("canceled").run();
  await subscription("canceled", end, 0, end).run();
  expect(await read()).toEqual({ kind: "ended", endedAt: end });
  await remove("canceled").run();
  await subscription("canceled", end).run();
  expect(await read()).toEqual({ kind: "ended", endedAt: end });
});

test("終わった契約が複数あれば、終わった時刻が新しいものを読む", async () => {
  await customer();
  await env.DB.batch([subscription("canceled", 300, 0, 120), subscription("canceled", 250)]);
  expect(await read()).toEqual({ kind: "ended", endedAt: 250 });
});

test("支払いの猶予の期限ちょうどから日付を出さない", async () => {
  await customer();
  await subscription("past_due").run();
  expect(await read(fixBy - 1)).toEqual({ kind: "past_due", plan: "year", fixBy });
  for (const now of [fixBy, fixBy + 1]) {
    expect(await read(now)).toEqual({ kind: "unpaid", plan: "year", pastDue: true });
  }
});
