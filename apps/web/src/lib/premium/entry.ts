export function premiumEntry(premium: boolean, offered: boolean): "perk" | "entry" | "hidden" {
  if (premium) return "perk";
  return offered ? "entry" : "hidden";
}
