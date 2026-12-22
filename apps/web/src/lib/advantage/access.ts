import { premiumEntry } from "#lib/premium/entry.ts";

export const advantageGameIds = ["reversi"] as const;

export const premiumInfoPath = "/premium";

export type AdvantageAccess = "graph" | "entry" | "hidden";

export function advantageAccess(
  gameId: string,
  premium: boolean,
  showEntry: boolean,
): AdvantageAccess {
  if (!advantageGameIds.some((id) => id === gameId)) return "hidden";
  const access = premiumEntry(premium, showEntry);
  return access === "perk" ? "graph" : access;
}
