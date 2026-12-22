export const advantageGameIds = ["reversi"] as const;

// TODO(TB-135): Premium の案内と申し込みの受付ができたら入口を出す。
const showPremiumEntry = false;
export const premiumInfoPath = "/premium";

export type AdvantageAccess = "graph" | "entry" | "hidden";

export function advantageAccess(
  gameId: string,
  premium: boolean,
  showEntry = showPremiumEntry,
): AdvantageAccess {
  if (!advantageGameIds.some((id) => id === gameId)) return "hidden";
  if (premium) return "graph";
  return showEntry ? "entry" : "hidden";
}
