import type { Seat } from "@tetraboard/game-core";
import type { PracticeGame } from "./match";

export type CpuRequest = {
  id: number;
  gameId: string;
  view: unknown;
  seat: Seat;
  level: unknown;
};

/** Worker の準備を待つ上限。過ぎたら画面のスレッドの CPU で選ぶ（ADR 0112）。 */
export const prepareTimeoutMs = 5000;

export function practiceCpu(game: PracticeGame) {
  let worker: Worker | undefined;
  let id = 0;
  let receive: ((data: unknown) => void) | undefined;

  let preparation: Promise<void> | undefined;
  let closed = false;

  function stopWorker() {
    worker?.terminate();
    worker = undefined;
    const done = receive;
    receive = undefined;
    done?.(null);
  }

  function request(message: CpuRequest | { gameId: string }) {
    return new Promise<unknown>((resolve) => {
      if (!worker) {
        resolve(null);
        return;
      }
      receive = resolve;
      try {
        // oxlint-disable-next-line unicorn/require-post-message-target-origin -- 専用 Worker には送信先の origin を渡さない。
        worker.postMessage(message);
      } catch {
        stopWorker();
      }
    });
  }

  async function prepareWorker() {
    try {
      worker = new Worker(new URL("./cpu-worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
        const done = receive;
        receive = undefined;
        done?.(data);
      });
      worker.addEventListener("error", stopWorker);
      worker.addEventListener("messageerror", stopWorker);
      let timer: ReturnType<typeof setTimeout> | undefined;
      const response = await Promise.race([
        request({ gameId: game.id }),
        new Promise<null>((resolve) => (timer = setTimeout(() => resolve(null), prepareTimeoutMs))),
      ]);
      clearTimeout(timer);
      if (
        !response ||
        typeof response !== "object" ||
        !("ready" in response) ||
        response.ready !== true
      )
        stopWorker();
    } catch {
      stopWorker();
    }
  }

  function prepare() {
    if (!closed) return (preparation ??= prepareWorker());
  }

  function close() {
    closed = true;
    stopWorker();
  }

  async function choose(view: unknown, seat: Seat, level: unknown, active: () => boolean) {
    await preparation;
    if (closed || !active()) return null;
    if (worker) {
      const current = ++id;
      const response = await request({ id: current, gameId: game.id, view, seat, level });
      if (closed) return null;
      if (
        response &&
        typeof response === "object" &&
        "id" in response &&
        response.id === current &&
        "action" in response
      ) {
        return response.action;
      }
      stopWorker();
    }
    return !closed && active() ? game.cpu?.choose(view, seat, level, Math.random) : null;
  }
  return { prepare, choose, close };
}
