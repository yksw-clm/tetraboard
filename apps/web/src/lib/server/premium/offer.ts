import { premiumPerks, type PremiumPerk } from "#lib/premium/perks.ts";
import { premiumConfig } from "./config";

// 特典の画面は load で受付を読み、premiumEntry に渡す。
export function premiumOffered(
  env: Parameters<typeof premiumConfig>[0],
  perks: readonly PremiumPerk[] = premiumPerks,
): boolean {
  const config = premiumConfig(env, { quiet: true });
  return config.ok && config.checkoutOpen && perks.some((perk) => perk.ready);
}
