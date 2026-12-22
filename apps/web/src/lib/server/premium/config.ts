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
  | "live_key_outside_production"
  | "test_key_in_production"
  | "bad_format";

function invalid(code: Exclude<ConfigError, "missing">) {
  logError("premium_config_invalid", { code });
  return { ok: false, code } as const;
}

export function premiumConfig(env: PremiumEnv): PremiumConfig | { ok: false; code: ConfigError } {
  const {
    STRIPE_SECRET_KEY: secretKey,
    STRIPE_WEBHOOK_SECRET: webhookSecret,
    STRIPE_PRICE_MONTH: month,
    STRIPE_PRICE_YEAR: year,
    DEPLOY_ENV,
  } = env;
  if (!secretKey || !webhookSecret || !month || !year) return { ok: false, code: "missing" };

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
