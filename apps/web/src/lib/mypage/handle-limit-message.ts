import {
  DAY_MS,
  HANDLE_TOTAL_LIMIT,
  HANDLE_WINDOW_DAYS,
  HANDLE_WINDOW_LIMIT,
  remainingHandleChanges,
  type HandleChange,
  type HandleLimit,
} from "#lib/profile/handle-quota.ts";
import { dateWithoutYear } from "./records";

const windowRule = `新しい ID に変えられるのは ${HANDLE_WINDOW_DAYS} 日に ${HANDLE_WINDOW_LIMIT} 回まで`;

export function handleLimitMessage(limit: HandleLimit, now: number): string {
  const restore = "前に使った ID には戻せます。";
  if (limit.limit === "total") {
    return `新しい ID に変えられるのは全部で ${HANDLE_TOTAL_LIMIT} 回までで、すべて使いました。${restore}`;
  }
  const days = Math.max(0, Math.ceil((limit.nextAt - now) / DAY_MS));
  return `${windowRule}です。${dateWithoutYear(limit.nextAt)}（あと ${days} 日）からまた変えられます。${restore}`;
}

export function newHandleMessage(
  handle: string,
  current: string | null,
  change: HandleChange,
): string {
  const history = current
    ? "前の ID はほかの人には使えないまま残り、あなたはいつでも戻せます。"
    : "一度使った ID は、ほかの人には使えなくなります。";
  return `@${handle} は新しい ID です。${windowRule}、全部で ${HANDLE_TOTAL_LIMIT} 回までです。この ${HANDLE_WINDOW_DAYS} 日で ${change.windowUsed + 1} 回目、全部で ${change.totalUsed + 1} 回目になります。${history}`;
}

export function remainingHandleMessage(totalUsed: number): string | null {
  const remaining = remainingHandleChanges(totalUsed);
  return remaining >= 1 && remaining <= 3
    ? `新しい ID に変えられるのは、全部であと ${remaining} 回です。`
    : null;
}
