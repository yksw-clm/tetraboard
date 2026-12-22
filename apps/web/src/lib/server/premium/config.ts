import { logError } from "@tetraboard/error-log";

type PremiumEnv = Pick<
  Cloudflare.Env,
  | "DEPLOY_ENV"
  | "PREMIUM_CHECKOUT"
  | "STRIPE_SECRET_KEY"
  | "STRIPE_WEBHOOK_SECRET"
  | "STRIPE_PRICE_MONTH"
  | "STRIPE_PRICE_YEAR"
>;

export type PremiumConfig = {
  ok: true;
  secretKey: string;
  webhookSecret: string;
  prices: { month: string; year: string };
  checkoutOpen: boolean;
  envName: "production" | "staging" | "local";
  livemode: boolean;
};

type ConfigError =
  | "missing"
  | "partial"
  | "live_key_outside_production"
  | "test_key_in_production"
  | "bad_format";

export function premiumConfig(
  env: PremiumEnv,
  { quiet = false }: { quiet?: boolean } = {},
): PremiumConfig | { ok: false; code: ConfigError } {
  function invalid(code: Exclude<ConfigError, "missing">) {
    if (!quiet) logError("premium_config_invalid", { code });
    return { ok: false, code } as const;
  }
  const {
    STRIPE_SECRET_KEY: secretKey,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_MONTH: month,
    STRIPE_PRICE_YEAR: year,
    DEPLOY_ENV,
  } = env;
  const given = [secretKey, webhookSecret, month, year].filter(Boolean).length;
  // 4 つともないのは、まだ準備していない環境。一部だけ、または受付を開いたのに値がないときは置き忘れとして知らせる。
  if (given === 0) {
    return env.PREMIUM_CHECKOUT === "open" ? invalid("partial") : { ok: false, code: "missing" };
  }
  if (!secretKey || !webhookSecret || !month || !year) return invalid("partial");

  const envName = DEPLOY_ENV === "production" || DEPLOY_ENV === "staging" ? DEPLOY_ENV : "local";
  const livemode = envName === "production";
  const keyMode = /^(?:sk|rk)_(live|test)_/.exec(secretKey)?.[1];
  if (keyMode === "live" && !livemode) return invalid("live_key_outside_production");
  if (keyMode === "test" && livemode) return invalid("test_key_in_production");
  if (
    !keyMode ||
    !webhookSecret.startsWith("whsec_") ||
    !month.startsWith("price_") ||
    !year.startsWith("price_")
  ) {
    return invalid("bad_format");
  }

  return {
    ok: true,
    secretKey,
    webhookSecret,
    prices: { month, year },
    checkoutOpen: env.PREMIUM_CHECKOUT === "open",
    envName,
    livemode,
  };
}
