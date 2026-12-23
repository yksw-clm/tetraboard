import { env } from "cloudflare:workers";
import type { PremiumMenu } from "#lib/premium/menu.ts";
import { getAccountWithPremium } from "#lib/server/account/account.ts";
import { loginProviders } from "#lib/server/auth/providers.ts";
import { readUnread } from "#lib/server/notifications/header.ts";
import { premiumOffered } from "#lib/server/premium/offer.ts";
import type { LayoutServerLoad } from "./$types";

export const load = (async ({ locals, cookies, setHeaders }) => {
  setHeaders({ "Cache-Control": "no-store" });
  const [{ account, paymentIssue }, unread] = await Promise.all([
    getAccountWithPremium(env.DB, locals.session),
    readUnread(env.DB, locals.session?.accountId ?? null, cookies).catch(() => false),
  ]);
  let premiumMenu: PremiumMenu | null = null;
  if (account.state === "member") {
    if (paymentIssue) premiumMenu = "payment";
    else if (account.premium) premiumMenu = "member";
    else if (premiumOffered(env)) premiumMenu = "offer";
  }
  return {
    suspension: locals.session?.suspension ?? null,
    account,
    bell: { unread },
    ...(premiumMenu === null ? {} : { premiumMenu }),
    availableProviders: loginProviders(env).map(({ id }) => id),
    // 毎週の大会を閉じている間は、ナビに「大会」を出さない（ADR 0209）。
    ...(env.WEEKLY_TOURNAMENTS === "open" ? { tournamentsOpen: true as const } : {}),
  };
}) satisfies LayoutServerLoad;
