import { expect, test } from "vitest";
import { nextPremiumDate, type PremiumPlan } from "./renewal-date";

test.each<[string, PremiumPlan, string]>([
  ["2027-01-30T23:00:00Z", "month", "2027年3月1日"],
  ["2027-01-31T00:00:00Z", "month", "2027年2月28日"],
  ["2028-01-31T00:00:00Z", "month", "2028年2月29日"],
  ["2028-02-29T00:00:00Z", "year", "2029年2月28日"],
  ["2026-12-31T00:00:00Z", "month", "2027年1月31日"],
  ["2026-12-23T00:00:00Z", "year", "2027年12月23日"],
])("%s から %s 後は %s", (today, plan, expected) => {
  expect(nextPremiumDate(Date.parse(today), plan)).toBe(expected);
});
