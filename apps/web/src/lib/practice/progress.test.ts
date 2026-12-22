import { afterEach, expect, test, vi } from "vitest";
import { lobbyGame } from "#lib/lobby/catalog.ts";
import { practiceCpu, prepareTimeoutMs } from "./cpu";
import { loadPracticeRules } from "./cpu-rules";
import { practiceProgress } from "./progress";

const lobby = lobbyGame("reversi")!;
const game = (await loadPracticeRules(lobby.id))!;
const action = { type: "place", x: 3, y: 2 };

class FakeWorker extends EventTarget {
  postMessage = vi.fn<() => void>();
  terminate = vi.fn<() => void>();

  reply(data: unknown) {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
}

function fakeWorker() {
  const worker = new FakeWorker();
  const open = vi.fn<() => FakeWorker>(function () {
    return worker;
  });
  vi.stubGlobal("Worker", open);
  return { worker, open };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("Worker の準備中に初期局面を出し、準備のあとに CPU が指す", async () => {
  vi.useFakeTimers();
  const { worker } = fakeWorker();
  vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("localStorage", {
    getItem: () => JSON.stringify({ level: 1, side: "second", mode: "singles" }),
  });
  const update = vi.fn<Parameters<typeof practiceProgress>[2]>();
  const progress = practiceProgress(game, lobby, update, vi.fn());
  try {
    progress.start();
    expect(update).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ status: "playing", pendingSeats: [expect.any(Number)] }),
      expect.any(Array),
    );
    await vi.advanceTimersByTimeAsync(1200);
    expect(worker.postMessage.mock.calls).toEqual([[{ gameId: lobby.id }]]);
    expect(update).toHaveBeenCalledOnce();
    worker.reply({ ready: true });
    await vi.advanceTimersByTimeAsync(0);
    expect(worker.postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ id: 1 }));
    worker.reply({ id: 1, action });
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1]?.[0].pendingSeats).toEqual([update.mock.calls[0]?.[0].yourSeat]);
  } finally {
    progress.close();
  }
});

test.each([false, true])("準備の失敗か終了で Worker を閉じる（終了: %s）", async (closed) => {
  const { worker, open } = fakeWorker();
  const chooseOnMain = vi.fn<() => typeof action>(() => action);
  const cpu = practiceCpu({ ...game, cpu: { ...game.cpu!, choose: chooseOnMain } });
  const ready = cpu.prepare();
  expect(cpu.prepare()).toBe(ready);
  expect(open).toHaveBeenCalledOnce();
  const choice = cpu.choose({}, 0, 1, () => true);
  if (closed) cpu.close();
  else worker.reply({ error: true });
  expect(await choice).toEqual(closed ? null : action);
  expect(chooseOnMain).toHaveBeenCalledTimes(closed ? 0 : 1);
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledOnce();
});

test("Worker の準備が上限を過ぎたら画面のスレッドで選ぶ", async () => {
  vi.useFakeTimers();
  const { worker } = fakeWorker();
  const chooseOnMain = vi.fn<() => typeof action>(() => action);
  const cpu = practiceCpu({ ...game, cpu: { ...game.cpu!, choose: chooseOnMain } });
  void cpu.prepare();
  const choice = cpu.choose({}, 0, 1, () => true);
  await vi.advanceTimersByTimeAsync(prepareTimeoutMs - 1);
  expect(chooseOnMain).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(await choice).toEqual(action);
  expect(worker.terminate).toHaveBeenCalledOnce();
});
