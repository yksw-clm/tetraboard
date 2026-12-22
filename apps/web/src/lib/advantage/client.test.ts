import { afterEach, expect, test, vi } from "vitest";
import { startAdvantage } from "./client";
import type { AdvantageRequest, AdvantageResponse } from "./protocol";

class FakeWorker extends EventTarget {
  postMessage = vi.fn<(request: AdvantageRequest) => void>();
  terminate = vi.fn<() => void>();

  reply(data: AdvantageResponse) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function options(key: string, states: readonly unknown[] = [{}, {}]) {
  return {
    gameId: "reversi",
    key,
    states,
    onPoint: vi.fn<Parameters<typeof startAdvantage>[0]["onPoint"]>(),
    onDone: vi.fn<() => void>(),
    onError: vi.fn<() => void>(),
  };
}

afterEach(() => vi.unstubAllGlobals());

test.each([null, { score: 3, exact: true }] as const)(
  "止めた局は直前の点 %j を引き継いで再開する",
  async (previous) => {
    const first = new FakeWorker();
    const second = new FakeWorker();
    const open = vi
      .fn<() => FakeWorker>(function () {
        return second;
      })
      .mockImplementationOnce(function () {
        return first;
      });
    vi.stubGlobal("Worker", open);
    const key = `resume-${previous?.exact ?? false}:1`;
    const calls = options(key);
    const point = { score: 4, exact: true };

    const job = startAdvantage(calls);
    await Promise.resolve();
    expect(first.postMessage).toHaveBeenCalledExactlyOnceWith({
      gameId: "reversi",
      states: calls.states,
      from: 0,
      previousExact: false,
    });
    first.reply({ index: 0, advantage: previous });
    job.stop();
    first.reply({ index: 1, advantage: point });
    expect(first.terminate).toHaveBeenCalledOnce();
    expect(calls.onPoint.mock.calls).toEqual([[0, previous]]);
    expect(calls.onDone).not.toHaveBeenCalled();

    const resumed = options(key);
    startAdvantage(resumed);
    await Promise.resolve();
    expect(resumed.onPoint.mock.calls).toEqual([[0, previous]]);
    expect(second.postMessage).toHaveBeenCalledExactlyOnceWith({
      gameId: "reversi",
      states: resumed.states,
      from: 1,
      previousExact: previous?.exact === true,
    });
    second.reply({ index: 1, advantage: point });
    second.reply({ done: true });
    expect(resumed.onPoint.mock.calls).toEqual([
      [0, previous],
      [1, point],
    ]);
    expect(resumed.onDone).toHaveBeenCalledOnce();
    expect(second.terminate).toHaveBeenCalledOnce();

    const cached = options(key);
    startAdvantage(cached);
    await Promise.resolve();
    expect(open).toHaveBeenCalledTimes(2);
    expect(cached.onPoint.mock.calls).toEqual([
      [0, previous],
      [1, point],
    ]);
    expect(cached.onDone).toHaveBeenCalledOnce();
  },
);

test("最近開いた 20 局を残す", async () => {
  const open = vi.fn<() => FakeWorker>(function () {
    return new FakeWorker();
  });
  vi.stubGlobal("Worker", open);

  async function complete(key: string) {
    startAdvantage(options(key, [{}]));
    await Promise.resolve();
    const worker = open.mock.results.at(-1)!.value;
    worker.reply({ index: 0, advantage: null });
    worker.reply({ done: true });
  }

  for (let index = 0; index < 20; index++) await complete(`recent-${index}:1`);
  await complete("recent-0:1");
  expect(open).toHaveBeenCalledTimes(20);
  await complete("recent-20:1");

  const kept = options("recent-0:1", [{}]);
  startAdvantage(kept);
  await Promise.resolve();
  expect(kept.onDone).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledTimes(21);

  const evicted = startAdvantage(options("recent-1:1", [{}]));
  await Promise.resolve();
  expect(open).toHaveBeenCalledTimes(22);
  evicted.stop();
});

test("Worker の作成や計算に失敗すると onError で知らせる", async () => {
  const unavailable = options("unavailable:1");
  vi.stubGlobal("Worker", undefined);
  startAdvantage(unavailable);
  await Promise.resolve();
  expect(unavailable.onError).toHaveBeenCalledOnce();
  expect(unavailable.onPoint).not.toHaveBeenCalled();

  const worker = new FakeWorker();
  vi.stubGlobal("Worker", function () {
    return worker;
  });
  const failed = options("failed:1");
  startAdvantage(failed);
  await Promise.resolve();
  worker.reply({ error: true });
  expect(failed.onError).toHaveBeenCalledOnce();
  expect(failed.onDone).not.toHaveBeenCalled();
  expect(worker.terminate).toHaveBeenCalledOnce();
});
