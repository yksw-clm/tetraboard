import {
  DAY_MS,
  HANDLE_TOTAL_LIMIT,
  HANDLE_WINDOW_DAYS,
  HANDLE_WINDOW_LIMIT,
  type HandleLimit,
} from "#lib/profile/handle-quota.ts";
import { dateWithoutYear } from "./records";

export const windowRule = `新しい ID に変えられるのは ${HANDLE_WINDOW_DAYS} 日に ${HANDLE_WINDOW_LIMIT} 回まで`;

export function handleLimitMessage(limit: HandleLimit, now: number): string {
  const restore = "前に使った ID には戻せます。";
  if (limit.limit === "total") {
    return `新しい ID に変えられるのは全部で ${HANDLE_TOTAL_LIMIT} 回までで、すべて使いました。${restore}`;
  }
  const days = Math.max(0, Math.ceil((limit.nextAt - now) / DAY_MS));
  return `${windowRule}です。${dateWithoutYear(limit.nextAt)}（あと ${days} 日）からまた変えられます。${restore}`;
}
