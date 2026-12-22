import { env } from "cloudflare:workers";
import { afterEach, expect, test, vi } from "vitest";
import { countD1Trips } from "../../../../test/d1-trips";
import { isPremium, PREMIUM_GRACE_MS, premiumUntilSql, readPremiumUntil } from "./entitlement";

const accountId = "premium-entitlement";
const start = 1000;
const end = 2_000_000_000;

async function addAccount() {
  await env.DB.prepare("INSERT INTO accounts VALUES (?, 0)").bind(accountId).run();
}

async function addSubscription(status: string, cancel = 0, periodEnd = end, id = "sub_main") {
  await env.DB.prepare(
    "INSERT INTO premium_subscriptions (subscription_id, account_id, status, plan, current_period_start, current_period_end, cancel_at_period_end, updated_at) VALUES (?, ?, ?, 'month', ?, ?, ?, 0)",
  )
    .bind(id, accountId, status, start, periodEnd, cancel)
    .run();
}

afterEach(async () => {
  vi.restoreAllMocks();
  await env.DB.prepare("DELETE FROM accounts WHERE id = ?").bind(accountId).run();
});

test.each([
  ["active", 0, end + PREMIUM_GRACE_MS],
  ["trialing", 0, end + PREMIUM_GRACE_MS],
  ["active", 1, end],
  ["trialing", 1, end],
  ["past_due", 0, start + PREMIUM_GRACE_MS],
  ["unpaid", 0, null],
  ["canceled", 0, null],
  ["incomplete", 0, null],
  ["incomplete_expired", 0, null],
  ["paused", 0, null],
  ["unknown", 0, null],
] as const)("状態 %s、解約予約 %i の資格期限を読む", async (status, cancel, expected) => {
  await addAccount();
  await addSubscription(status, cancel);
  const until = await readPremiumUntil(env.DB, accountId);
  expect(until).toBe(expected);
  expect(isPremium(until, start)).toBe(expected !== null);
  const boundary = expected ?? start;
  expect(isPremium(until, boundary - 1)).toBe(expected !== null);
  expect(isPremium(until, boundary)).toBe(false);
  expect(isPremium(until, boundary + 1)).toBe(false);
});

test("最も遅い期限を、すでにある SELECT と同じ往復で読む", async () => {
  await addAccount();
  expect(await readPremiumUntil(env.DB, accountId)).toBeNull();
  await addSubscription("active", 1);
  await addSubscription("active", 0, end + 1, "sub_later");
  const trips = countD1Trips();
  expect(
    await env.DB.prepare(
      `SELECT id, ${premiumUntilSql("?1")} AS premium_until FROM accounts WHERE id = ?1`,
    )
      .bind(accountId)
      .first(),
  ).toEqual({ id: accountId, premium_until: end + 1 + PREMIUM_GRACE_MS });
  expect(trips()).toBe(1);
  expect(await readPremiumUntil(env.DB, accountId)).toBe(end + 1 + PREMIUM_GRACE_MS);
  expect(trips()).toBe(2);
});
