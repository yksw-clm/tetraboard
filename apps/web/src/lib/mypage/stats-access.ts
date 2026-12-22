import { premiumEntry } from "#lib/premium/entry.ts";

export type StatsAccess = "stats" | "entry" | "hidden";

export function statsAccess(premium: boolean, showEntry: boolean): StatsAccess {
  const access = premiumEntry(premium, showEntry);
  return access === "perk" ? "stats" : access;
}
