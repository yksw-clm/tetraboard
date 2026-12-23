import { env } from "cloudflare:workers";
import { error, fail, redirect } from "@sveltejs/kit";
import { logError } from "@tetraboard/error-log";
import { readSessionDevices } from "#lib/server/account/devices.ts";
import { openPortal } from "#lib/server/premium/checkout.ts";
import { premiumConfig } from "#lib/server/premium/config.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import { createStripe } from "#lib/server/premium/stripe.ts";
import { readPremiumSummary } from "#lib/server/premium/summary.ts";
import type { Actions, PageServerLoad } from "./$types";

export const load: PageServerLoad = async ({ locals: { session }, parent }) => {
  const now = Date.now();
  const empty = { devices: [], deviceTotal: 0 };
  const [premiumSummary, { devices, deviceTotal }] = await Promise.all([
    session ? readPremiumSummary(env.DB, session.accountId, now) : null,
    session
      ? parent().then(({ account }) =>
          account.state === "member" ? readSessionDevices(env.DB, session, now) : empty,
        )
      : empty,
  ]);
  return {
    premiumSummary,
    devices,
    deviceTotal,
    deviceNow: now,
    portalAvailable: premiumConfig(env, { quiet: true }).ok,
    offered: premiumOffered(env),
    suspended: Boolean(session?.suspension),
  };
};

export const actions = {
  portal: async ({ locals: { session }, url }) => {
    if (!session) redirect(303, "/login?returnTo=%2Fsettings%2Faccount");
    const config = premiumConfig(env);
    if (!config.ok) error(404);

    let result: Awaited<ReturnType<typeof openPortal>>;
    try {
      const { success } = await env.PREMIUM_RATE_LIMITER.limit({
        key: `premium:${session.accountId}`,
      });
      if (!success) return fail(429, { portalError: "rate_limited" } as const);

      result = await openPortal({
        stripe: createStripe({ secretKey: config.secretKey, deadline: AbortSignal.timeout(8000) }),
        db: env.DB,
        config,
        accountId: session.accountId,
        returnUrl: `${url.origin}/settings/account`,
      });
    } catch {
      logError("premium_portal_failed", { route: "/settings/account" });
      return fail(502, { portalError: "stripe_failed" } as const);
    }
    if (result.kind === "none") error(404);
    redirect(303, result.url, { external: ["https://billing.stripe.com"] });
  },
} satisfies Actions;
