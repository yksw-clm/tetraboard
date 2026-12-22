import { afterEach, expect, test, vi } from "vitest";
import { createAdvantage } from "./calculation";
import type { AdvantageRequest, AdvantageResponse } from "./protocol";

class FakeWorker extends EventTarget {
  postMessage = vi.fn<(request: AdvantageRequest) => void>();
  terminate = vi.fn<() => void>();

  reply(data: AdvantageResponse) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

afterEach(() => vi.unstubAllGlobals());

test("開くまで Worker を作らず、画面の購読を外すと計算を止める", async () => {
  const worker = new FakeWorker();
  const launch = vi.fn<() => FakeWorker>(function () {
    return worker;
  });
  vi.stubGlobal("Worker", launch);
  const calculation = createAdvantage();
  const update = vi.fn<Parameters<typeof calculation.subscribe>[0]>();
  const unsubscribe = calculation.subscribe(update);
  await Promise.resolve();
  expect(launch).not.toHaveBeenCalled();

  const request = { gameId: "reversi", key: "open-calculation", states: [{}, {}] };
  const makeRequest = vi.fn<() => typeof request>(() => request);
  calculation.open(makeRequest);
  calculation.open(makeRequest);
  await Promise.resolve();
  expect(makeRequest).toHaveBeenCalledOnce();
  expect(launch).toHaveBeenCalledOnce();
  const point = { score: 3, exact: false };
  worker.reply({ index: 0, advantage: point });
  expect(update).toHaveBeenLastCalledWith({ points: [point], failed: false });

  unsubscribe();
  expect(worker.terminate).toHaveBeenCalledOnce();
  update.mockClear();
  worker.reply({ error: true });
  expect(update).not.toHaveBeenCalled();
});
