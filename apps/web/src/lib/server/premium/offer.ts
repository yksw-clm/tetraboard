import { premiumPerks, type PremiumPerk } from "#lib/premium/perks.ts";
import { premiumConfig } from "./config";

export function premiumOffered(
  env: Parameters<typeof premiumConfig>[0],
  perks: readonly PremiumPerk[] = premiumPerks,
): boolean {
  const config = premiumConfig(env, { quiet: true });
  return config.ok && config.checkoutOpen && perks.some((perk) => perk.ready);
}
