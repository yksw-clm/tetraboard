import { afterEach, expect, test, vi } from "vitest";
import { premiumConfig } from "./config";

const fixture = {
  STRIPE_SECRET_KEY: "rk_test_fake",
  STRIPE_WEBHOOK_SECRET: "whsec_fake",
  STRIPE_PRICE_MONTH: "price_month",
  STRIPE_PRICE_YEAR: "price_year",
};

afterEach(() => vi.restoreAllMocks());

test("値がなければログを出さずに決済を閉じる", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(premiumConfig({})).toEqual({ ok: false, code: "missing" });
  expect(log).not.toHaveBeenCalled();
});

test("受付を開いたのに値がなければ知らせる", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(premiumConfig({ PREMIUM_CHECKOUT: "open" })).toEqual({ ok: false, code: "partial" });
  expect(log).toHaveBeenCalledExactlyOnceWith({ event: "premium_config_invalid", code: "partial" });
});

test.each([
  [{ DEPLOY_ENV: "staging", STRIPE_SECRET_KEY: "sk_live_fake" }, "live_key_outside_production"],
  [{ STRIPE_SECRET_KEY: "rk_live_fake" }, "live_key_outside_production"],
  [{ DEPLOY_ENV: "production" }, "test_key_in_production"],
  [{ STRIPE_SECRET_KEY: "pk_test_fake" }, "bad_format"],
  [{ STRIPE_WEBHOOK_SECRET: "invalid" }, "bad_format"],
  [{ STRIPE_PRICE_MONTH: "invalid" }, "bad_format"],
  [{ STRIPE_PRICE_YEAR: "invalid" }, "bad_format"],
  [{ STRIPE_PRICE_YEAR: undefined }, "partial"],
  [{ STRIPE_SECRET_KEY: "" }, "partial"],
])("不正な設定を断る %#", (overrides, code) => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  expect(premiumConfig({ ...fixture, ...overrides })).toEqual({ ok: false, code });
  expect(log).toHaveBeenCalledExactlyOnceWith({ event: "premium_config_invalid", code });
});

test("環境と受付の設定を読む", () => {
  expect(premiumConfig(fixture)).toEqual({
    ok: true,
    secretKey: fixture.STRIPE_SECRET_KEY,
    webhookSecret: fixture.STRIPE_WEBHOOK_SECRET,
    prices: { month: fixture.STRIPE_PRICE_MONTH, year: fixture.STRIPE_PRICE_YEAR },
    envName: "local",
    livemode: false,
    checkoutOpen: false,
  });
  expect(premiumConfig({ ...fixture, DEPLOY_ENV: "staging" })).toMatchObject({
    ok: true,
    envName: "staging",
    livemode: false,
    checkoutOpen: false,
  });
  expect(
    premiumConfig({
      ...fixture,
      DEPLOY_ENV: "production",
      STRIPE_SECRET_KEY: "rk_live_fake",
      PREMIUM_CHECKOUT: "open",
    }),
  ).toMatchObject({ ok: true, envName: "production", livemode: true, checkoutOpen: true });
});
