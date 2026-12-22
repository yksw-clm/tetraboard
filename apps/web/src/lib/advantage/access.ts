export const advantageGameIds = ["reversi"] as const;

export const premiumInfoPath = "/premium";

export type AdvantageAccess = "graph" | "entry" | "hidden";

export function advantageAccess(
  gameId: string,
  premium: boolean,
  showEntry: boolean,
): AdvantageAccess {
  if (!advantageGameIds.some((id) => id === gameId)) return "hidden";
  if (premium) return "graph";
  return showEntry ? "entry" : "hidden";
}
