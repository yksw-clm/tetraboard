import type { OwnProfile } from "#lib/profile/players.ts";

export type ProviderId = "google" | "discord" | "x";

export const providerLabels: Record<ProviderId, string> = {
  google: "Google",
  discord: "Discord",
  x: "X",
};

export function isProviderId(value: unknown): value is ProviderId {
  return value === "google" || value === "discord" || value === "x";
}

export type Account =
  | { state: "none" }
  | { state: "guest"; id: string; profile: OwnProfile; premium?: true }
  | { state: "member"; id: string; profile: OwnProfile; premium?: true; providers: ProviderId[] };
