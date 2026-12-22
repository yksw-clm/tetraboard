import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { logError } from "@tetraboard/error-log";
import { writeUsage } from "@tetraboard/usage-events";
import { legalLinks } from "#lib/premium/legal-links.ts";
import { premiumPerks } from "#lib/premium/perks.ts";
import { completeCheckout, startCheckout } from "#lib/server/premium/checkout.ts";
import { premiumConfig } from "#lib/server/premium/config.ts";
import { isPremium, readPremiumUntil } from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { createStripe } from "#lib/server/premium/stripe.ts";
import type { Actions, PageServerLoad } from "./$types";

const loginUrl = "/login?returnTo=%2Fpremium";

export const load: PageServerLoad = async ({ locals: { session }, url, parent }) => {
  const today = Date.now();
  const sessionId = url.searchParams.get("session_id");
  const offered = premiumOffered(env);
  let returned: "done" | "pending" | "canceled" | "error" | null = null;
  let premiumUntil: number | null = null;
  let nextRenewal: number | null = null;

  if (sessionId !== null) {
    if (!session) error(404);
    const config = premiumConfig(env);
    if (!config.ok) error(404);

    try {
      const result = await completeCheckout({
        stripe: createStripe({ secretKey: config.secretKey, deadline: AbortSignal.timeout(8000) }),
        db: env.DB,
        config,
        accountId: session.accountId,
        sessionId,
      });
      if (result.kind === "done") {
        premiumUntil = result.premiumUntil;
        // 資格の期限には猶予が含まれるため、更新日は契約の期間から読む。
        nextRenewal = await env.DB.prepare(
          `SELECT MAX(current_period_end) AS renewal FROM premium_subscriptions
           WHERE account_id = ? AND status IN ('active', 'trialing') AND cancel_at_period_end = 0`,
        )
          .bind(session.accountId)
          .first<number>("renewal");
        returned = "done";
      } else {
        premiumUntil = await readPremiumUntil(env.DB, session.accountId);
        if (result.kind === "pending") returned = "pending";
      }
    } catch {
      logError("premium_checkout_failed", { entry: "return" });
      returned = "error";
    }
  } else {
    if (!offered) error(404);
    if (session) premiumUntil = await readPremiumUntil(env.DB, session.accountId);
    if (url.searchParams.get("canceled") === "1") returned = "canceled";
  }

  if (returned === "done" || returned === "pending" || returned === "canceled") {
    writeUsage(env.USAGE_EVENTS, { name: "premium_checkout_returned", result: returned });
  }

  const { account } = await parent();
  return {
    applicant: account.state,
    suspended: Boolean(session?.suspension),
    premium: isPremium(premiumUntil, today),
    premiumUntil,
    nextRenewal,
    offered,
    today,
    perks: premiumPerks,
    legalLinks,
    returned,
  };
};

export const actions = {
  checkout: async ({ locals: { session }, request, url }) => {
    if (!premiumOffered(env)) error(404);
    if (!session) redirect(303, loginUrl);
    if (session.suspension) return fail(403, { code: "account_suspended" } as const);

    const form = await request.formData().catch(() => null);
    const plan = form?.get("plan");
    if (plan !== "month" && plan !== "year") return fail(400, { code: "invalid_plan" } as const);
    const config = premiumConfig(env);
    if (!config.ok) error(404);

    let result: Awaited<ReturnType<typeof startCheckout>>;
    try {
      const { success } = await env.PREMIUM_RATE_LIMITER.limit({
        key: `premium:${session.accountId}`,
      });
      if (!success) return fail(429, { code: "rate_limited" } as const);
      result = await startCheckout({
        stripe: createStripe({ secretKey: config.secretKey, deadline: AbortSignal.timeout(8000) }),
        db: env.DB,
        config,
        accountId: session.accountId,
        plan,
        successUrl: `${url.origin}/premium?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${url.origin}/premium?canceled=1`,
      });
    } catch {
      logError("premium_checkout_failed", { entry: "start" });
      return fail(502, { code: "stripe_failed" } as const);
    }

    if (result.kind === "redirect") {
      writeUsage(env.USAGE_EVENTS, { name: "premium_checkout_started", plan });
      redirect(303, result.url, { external: ["https://checkout.stripe.com"] });
    }
    if (result.kind === "manage") redirect(303, "/premium");
    if (result.kind === "guest") redirect(303, loginUrl);
    error(404);
  },
} satisfies Actions;
