import type { PremiumPlan } from "./plans";

export type { PremiumPlan } from "./plans";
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
  const date = new Date(today);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth() + (plan === "month" ? 1 : 12);
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return formatPremiumDate(
    Date.UTC(
      year,
      month,
      Math.min(date.getUTCDate(), lastDay),
      date.getUTCHours(),
      date.getUTCMinutes(),
      date.getUTCSeconds(),
      date.getUTCMilliseconds(),
    ),
  );
}
