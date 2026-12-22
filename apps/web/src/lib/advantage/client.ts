import type { Advantage, AdvantageRequest, AdvantageResponse } from "./protocol";

interface StartOptions {
  gameId: string;
  /** 棋譜の公開 ID を使う、ページのメモリ内の鍵。 */
  key: string;
  states: readonly unknown[];
  onPoint(index: number, advantage: Advantage | null): void;
  onDone(): void;
  onError(): void;
}

const cacheLimit = 20;
const cache = new Map<string, { total: number; points: (Advantage | null)[] }>();

export function startAdvantage({ gameId, key, states, onPoint, onDone, onError }: StartOptions) {
  const previous = cache.get(key);
  const entry = previous?.total === states.length ? previous : { total: states.length, points: [] };
  cache.delete(key);
  cache.set(key, entry);
  const oldest = cache.keys().next().value;
  if (cache.size > cacheLimit && oldest !== undefined) cache.delete(oldest);

  let stopped = false;
  let worker: Worker | undefined;
  let next = 0;

  function stop() {
    stopped = true;
    worker?.terminate();
    worker = undefined;
  }

  function fail() {
    if (stopped) return;
    stop();
    onError();
  }

  function done() {
    stop();
    onDone();
  }

  // 保存済みの点だけを返す場合も、呼び出し元が最初の通知の前に stop を受け取れる。
  queueMicrotask(() => {
    if (stopped) return;
    for (const point of entry.points) {
      onPoint(next++, point);
      if (stopped) return;
    }
    if (next === states.length) {
      done();
      return;
    }

    try {
      worker = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", ({ data }: MessageEvent<AdvantageResponse>) => {
        if (stopped) return;
        if ("index" in data && data.index === next && next < states.length) {
          // 同じ棋譜を複数開いたときも、計算済みの先頭部分だけを共有する。
          if (next === entry.points.length) entry.points.push(data.advantage);
          onPoint(next++, data.advantage);
        } else if ("done" in data && next === states.length) {
          done();
        } else {
          fail();
        }
      });
      worker.addEventListener("error", fail);
      worker.addEventListener("messageerror", fail);
      const request: AdvantageRequest = {
        gameId,
        states,
        from: next,
        previousExact: entry.points[next - 1]?.exact === true,
      };
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 専用 Worker には origin を渡さない。
      worker.postMessage(request);
    } catch {
      fail();
    }
  });

  return { stop };
}
