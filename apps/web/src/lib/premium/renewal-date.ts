export type PremiumPlan = "month" | "year";

const jstOffset = 9 * 60 * 60 * 1000;
const jstFormat = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "long",
  day: "numeric",
});

export function formatPremiumDate(timestamp: number): string {
  return jstFormat.format(timestamp);
}

export function nextPremiumDate(today: number, plan: PremiumPlan): string {
  const jst = new Date(today + jstOffset);
  const year = jst.getUTCFullYear();
  const month = jst.getUTCMonth() + (plan === "month" ? 1 : 12);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return formatPremiumDate(Date.UTC(year, month, Math.min(jst.getUTCDate(), lastDay)) - jstOffset);
}
