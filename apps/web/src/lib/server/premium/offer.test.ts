import { expect, test, vi } from "vitest";
import { premiumPerks } from "#lib/premium/perks.ts";
import { premiumOffered } from "./offer";

const config = {
  STRIPE_SECRET_KEY: "sk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_PRICE_MONTH: "price_month",
  STRIPE_PRICE_YEAR: "price_year",
};
const ready = [{ ...premiumPerks[0]!, ready: true }];

test("決済の設定がそろい、受付が開いていて、使える特典があるときだけ申し込める", () => {
  expect(premiumOffered({}, ready)).toBe(false);
  expect(premiumOffered({ ...config, PREMIUM_CHECKOUT: "closed" }, ready)).toBe(false);
  expect(premiumOffered({ ...config, PREMIUM_CHECKOUT: "open" }, [])).toBe(false);
  expect(premiumOffered({ ...config, PREMIUM_CHECKOUT: "open" }, ready)).toBe(true);
});

test("受付の判定で決済設定の不備をログに出さない", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(premiumOffered({ PREMIUM_CHECKOUT: "open" }, ready)).toBe(false);
    expect(log).not.toHaveBeenCalled();
  } finally {
    log.mockRestore();
  }
});
