import { parseHandle } from "./rules";

export const HANDLE_WINDOW_DAYS = 30;
export const HANDLE_WINDOW_LIMIT = 2;
export const HANDLE_TOTAL_LIMIT = 10;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const HANDLE_WINDOW_MS = HANDLE_WINDOW_DAYS * DAY_MS;

export interface HandleChange {
  windowUsed: number;
  totalUsed: number;
  nextAt: number | null;
  pastHandles: string[];
}

export type HandleLimit = { limit: "total" } | { limit: "window"; nextAt: number };

export interface HandleClaim {
  handle: string;
  claimed_at: number;
}

export function summarizeHandleChange(
  newestFirst: HandleClaim[],
  currentHandle: string | null,
  now: number,
): HandleChange {
  const recent = newestFirst.filter(({ claimed_at }) => claimed_at > now - HANDLE_WINDOW_MS);
  const lastAllowed = recent[HANDLE_WINDOW_LIMIT - 1];
  return {
    windowUsed: recent.length,
    totalUsed: newestFirst.length,
    nextAt: lastAllowed ? lastAllowed.claimed_at + HANDLE_WINDOW_MS : null,
    pastHandles: newestFirst
      .map(({ handle }) => handle)
      .filter((handle) => handle !== currentHandle),
  };
}

export function remainingHandleChanges(totalUsed: number): number {
  return Math.max(0, HANDLE_TOTAL_LIMIT - totalUsed);
}

export function handleLimit({
  totalUsed,
  nextAt,
}: Pick<HandleChange, "totalUsed" | "nextAt">): HandleLimit | null {
  if (remainingHandleChanges(totalUsed) === 0) return { limit: "total" };
  return nextAt === null ? null : { limit: "window", nextAt };
}

export function newHandle(
  input: string,
  current: string | null,
  change: HandleChange,
): string | null {
  if (handleLimit(change)) return null;
  const parsed = parseHandle(input);
  if (
    "error" in parsed ||
    !parsed.handle ||
    parsed.handle === current ||
    change.pastHandles.includes(parsed.handle)
  ) {
    return null;
  }
  return parsed.handle;
}
