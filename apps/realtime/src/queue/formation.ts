import { exports } from "cloudflare:workers";
import { logError } from "@tetraboard/error-log";
import { START_SWITCH_NAME } from "../start-switch.ts";

export async function matchStartPaused(entry: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("StartSwitch timeout")), 2000);
    });
    const { pausedUntil } = await Promise.race([
      exports.StartSwitch.getByName(START_SWITCH_NAME).read(),
      timeout,
    ]);
    return pausedUntil !== null && pausedUntil > Date.now();
  } catch {
    logError("start_switch_unavailable", { entry });
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export function shuffle<T>(ids: T[]) {
  const remaining = [...ids];
  return ids.flatMap(() => remaining.splice(Math.floor(Math.random() * remaining.length), 1));
}

const createTimeoutMs = 5000;

/** 1 回の呼び出しを 5 秒で見切る。呼び直しは同じ入力で行える（ADR 0125 決定 6）。 */
export async function createWithin<T>(create: () => Promise<T>, method: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${method} timeout`)), createTimeoutMs);
    });
    return await Promise.race([create(), timeout]);
  } finally {
    clearTimeout(timer);
  }
}
