import type { Seat } from "@tetraboard/game-core";
import type { PracticeGame } from "./match";

export type CpuRequest = {
  id: number;
  gameId: string;
  view: unknown;
  seat: Seat;
  level: unknown;
};

export function practiceCpu(game: PracticeGame) {
  let worker: Worker | undefined;
  let id = 0;
  let receive: ((data: unknown) => void) | undefined;

  function close() {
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
        close();
      }
    });
  }

  async function prepare() {
    try {
      worker = new Worker(new URL("./cpu-worker.ts", import.meta.url), { type: "module" });
      worker.addEventListener("message", ({ data }: MessageEvent<unknown>) => {
        const done = receive;
        receive = undefined;
        done?.(data);
      });
      worker.addEventListener("error", close);
      worker.addEventListener("messageerror", close);
      const response = await request({ gameId: game.id });
      if (
        !response ||
        typeof response !== "object" ||
        !("ready" in response) ||
        response.ready !== true
      )
        close();
    } catch {
      close();
    }
  }

  async function choose(view: unknown, seat: Seat, level: unknown, active: () => boolean) {
    if (worker) {
      const current = ++id;
      const response = await request({ id: current, gameId: game.id, view, seat, level });
      if (
        response &&
        typeof response === "object" &&
        "id" in response &&
        response.id === current &&
        "action" in response
      ) {
        return response.action;
      }
      close();
    }
    return active() ? game.cpu?.choose(view, seat, level, Math.random) : null;
  }
  return { prepare, choose, close };
}
