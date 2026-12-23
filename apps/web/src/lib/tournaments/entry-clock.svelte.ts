import { nextBoundary, pickEntry, type EntryTournament } from "./entry.ts";

const TICK_MS = 60_000;

/**
 * 入口の札に使う今の時刻。サーバーの時刻から始め、1 分ごとと、札の見え方が変わる時刻に進める
 * （開いたままのタブでも、始まり・最後の開始・結果待ちの終わりで札が替わる。ADR 0209）。
 */
export function createEntryClock(
  events: () => readonly EntryTournament[],
  serverNow: () => number,
) {
  let now = $state(serverNow());
  $effect(() => {
    const list = events();
    if (list.length === 0) return;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const time = Date.now();
      now = time;
      const boundary = nextBoundary(list, time) ?? Infinity;
      timer = setTimeout(tick, Math.max(0, Math.min(TICK_MS, boundary - time)) + 1);
    };
    tick();
    return () => clearTimeout(timer);
  });
  return {
    get now() {
      return now;
    },
    get entry() {
      return pickEntry(events(), now);
    },
  };
}
