export type ProviderId = "google" | "discord" | "x";

export const providerLabels: Record<ProviderId, string> = {
  google: "Google",
  discord: "Discord",
  x: "X",
};

export type Account =
  | { state: "none" }
  | { state: "guest"; id: string }
  | { state: "member"; id: string; providers: ProviderId[] };
