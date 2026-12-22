import { env } from "cloudflare:workers";
import type { PremiumMenu } from "#lib/premium/menu.ts";
import { getAccountWithPremium } from "#lib/server/account/account.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import { isPremium } from "#lib/server/premium/entitlement.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import type { LayoutServerLoad } from "./$types";

export const load = (async ({ locals, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  const { account, premiumUntil, paymentIssue } = await getAccountWithPremium(
    env.DB,
    locals.session,
  );
  let premiumMenu: PremiumMenu | null = null;
  if (account.state === "member") {
    if (paymentIssue) premiumMenu = "payment";
    else if (isPremium(premiumUntil, Date.now())) premiumMenu = "member";
    else if (premiumOffered(env)) premiumMenu = "offer";
  }
  return {
    suspension: locals.session?.suspension ?? null,
    account,
    ...(premiumMenu === null ? {} : { premiumMenu }),
    availableProviders: loginProviders(env).map(({ id }) => id),
  };
}) satisfies LayoutServerLoad;
