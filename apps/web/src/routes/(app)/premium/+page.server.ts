import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { logError } from "@tetraboard/error-log";
import { writeUsage } from "@tetraboard/usage-events";
import { legalLinks } from "#lib/premium/legal-links.ts";
import { premiumPerks } from "#lib/premium/perks.ts";
import { premiumPlans } from "#lib/premium/plans.ts";
import { completeCheckout, openPortal, startCheckout } from "#lib/server/premium/checkout.ts";
import { premiumConfig } from "#lib/server/premium/config.ts";
import {
  isPremium,
  readNextPremiumRenewal,
  readPremiumUntil,
} from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { createStripe } from "#lib/server/premium/stripe.ts";
import { readPremiumSummary, type PremiumSummary } from "#lib/server/premium/summary.ts";
import type { Actions, PageServerLoad } from "./$types";

const loginUrl = "/login?returnTo=%2Fpremium";

export const load: PageServerLoad = async ({ locals: { session }, url, parent }) => {
  const today = Date.now();
  const sessionId = url.searchParams.get("session_id");
  const offered = premiumOffered(env);
  let returned: "done" | "pending" | "canceled" | "expired" | "error" | null = null;
  let premiumUntil: number | null = null;
  let nextRenewal: number | null = null;
  let premiumSummary: PremiumSummary | null = null;

  if (sessionId !== null) {
    if (!session) {
      const returnTo = "/premium?" + new URLSearchParams({ session_id: sessionId });
      redirect(303, "/login?" + new URLSearchParams({ returnTo }));
    }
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
        nextRenewal = await readNextPremiumRenewal(env.DB, session.accountId);
        returned = "done";
      } else {
        if (offered) premiumUntil = await readPremiumUntil(env.DB, session.accountId);
        if (result.kind !== "invalid") returned = result.kind;
      }
      if (offered && isPremium(premiumUntil, today))
        premiumSummary = await readPremiumSummary(env.DB, session.accountId, today);
    } catch {
      logError("premium_checkout_failed", { entry: "return" });
      returned = "error";
    }
  } else {
    if (url.searchParams.get("canceled") === "1") returned = "canceled";
    if (offered && session) {
      premiumUntil = await readPremiumUntil(env.DB, session.accountId);
      if (isPremium(premiumUntil, today))
        premiumSummary = await readPremiumSummary(env.DB, session.accountId, today);
    }
  }

  if (!offered && returned === null) error(404);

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
    premiumSummary,
    offered,
    perks: offered ? premiumPerks : [],
    legalLinks: offered ? legalLinks : [],
    returned,
  };
};

export const actions = {
  checkout: async ({ locals: { session }, request, url }) => {
    const config = premiumConfig(env);
    if (!config.ok || !premiumOffered(env)) error(404);
    if (!session) redirect(303, loginUrl);
    if (session.suspension) return fail(403, { code: "account_suspended" } as const);

    const form = await request.formData().catch(() => null);
    const plan = form?.get("plan");
    if (plan !== "month" && plan !== "year") return fail(400, { code: "invalid_plan" } as const);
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
        amount: premiumPlans[plan].amount,
        currency: premiumPlans[plan].currency,
        successUrl: `${url.origin}/premium?session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${url.origin}/premium?canceled=1`,
      });
      if (
        result.kind === "manage" &&
        !isPremium(await readPremiumUntil(env.DB, session.accountId), Date.now())
      ) {
        return fail(409, { code: "payment_issue" } as const);
      }
    } catch {
      logError("premium_checkout_failed", { entry: "start" });
      return fail(502, { code: "stripe_failed" } as const);
    }

    if (result.kind === "redirect") {
      writeUsage(env.USAGE_EVENTS, { name: "premium_checkout_started", plan });
      redirect(303, result.url, { external: ["https://checkout.stripe.com"] });
    }
    if (result.kind === "price_mismatch") return fail(503, { code: "unavailable" } as const);
    if (result.kind === "manage") redirect(303, "/premium");
    if (result.kind === "guest") redirect(303, loginUrl);
    error(404);
  },
  portal: async ({ locals: { session }, url }) => {
    if (!session) redirect(303, loginUrl);
    const config = premiumConfig(env);
    if (!config.ok) error(404);

    let result: Awaited<ReturnType<typeof openPortal>>;
    try {
      const { success } = await env.PREMIUM_RATE_LIMITER.limit({
        key: `premium:${session.accountId}`,
      });
      if (!success) return fail(429, { code: "rate_limited", portal: true } as const);
      result = await openPortal({
        stripe: createStripe({ secretKey: config.secretKey, deadline: AbortSignal.timeout(8000) }),
        db: env.DB,
        config,
        accountId: session.accountId,
        returnUrl: `${url.origin}/premium`,
      });
    } catch {
      logError("premium_portal_failed", { route: "/premium" });
      return fail(502, { code: "stripe_failed", portal: true } as const);
    }
    if (result.kind === "none") error(404);
    redirect(303, result.url, { external: ["https://billing.stripe.com"] });
  },
} satisfies Actions;
