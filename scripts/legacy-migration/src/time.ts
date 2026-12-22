import { invalid } from "./jsonl.ts";
import type { Location } from "./jsonl.ts";

export function isoTime(value: string, location: Location, rule: string): number {
  const iso =
    /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/u.exec(value);
  const timestamp = Date.parse(value);
  if (!iso || !Number.isSafeInteger(timestamp)) invalid(location, rule);
  const [, year, month, day] = iso;
  const date = new Date(0);
  date.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (date.getUTCMonth() !== Number(month) - 1 || date.getUTCDate() !== Number(day))
    invalid(location, rule);
  return timestamp;
}

export function createdAt(value: unknown, location: Location, field = "createdAt"): number {
  const numeric = typeof value === "string" && /^[+-]?\d+$/u.test(value) ? Number(value) : value;
  if (typeof numeric === "number") {
    if (!Number.isSafeInteger(numeric) || numeric < 1e11 || numeric >= 1e14)
      invalid(location, field + " はミリ秒の整数（秒の疑い）");
    return numeric;
  }
  if (typeof numeric !== "string")
    invalid(location, field + " はミリ秒またはタイムゾーン付き ISO 8601");
  return isoTime(numeric, location, field + " はタイムゾーン付き ISO 8601");
}
