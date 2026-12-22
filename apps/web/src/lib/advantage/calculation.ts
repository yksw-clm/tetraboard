import { derived, writable } from "svelte/store";
import { startAdvantage } from "./client";
import type { Advantage } from "./protocol";

type Request = Pick<Parameters<typeof startAdvantage>[0], "gameId" | "key" | "states">;
type Result = { points: readonly (Advantage | null)[]; failed: boolean };

/** 棋譜を開いている間だけ計算する。最後の購読が外れたら Worker を止める。 */
export function createAdvantage() {
  const request = writable<Request | null>(null);
  const initial: Result = { points: [], failed: false };
  const result = derived(
    request,
    (next, set: (result: Result) => void) => {
      set(initial);
      if (!next) return;
      let points: Result["points"] = [];
      const job = startAdvantage({
        ...next,
        onPoint: (_, point) => {
          points = [...points, point];
          set({ points, failed: false });
        },
        onDone: () => {},
        onError: () => set({ points, failed: true }),
      });
      return job.stop;
    },
    initial,
  );

  return {
    subscribe: result.subscribe,
    open: (makeRequest: () => Request) => request.update((current) => current ?? makeRequest()),
  };
}
