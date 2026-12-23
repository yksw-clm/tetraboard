import { afterEach, expect, onTestFinished, test, vi } from "vitest";
import { settings } from "#lib/settings/settings.svelte.ts";
import { settingsKey } from "#lib/settings/read.ts";
import { soundUrls } from "./assets";
import { createPlayer } from "./player";

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.removeItem(settingsKey);
  window.dispatchEvent(
    new StorageEvent("storage", { key: settingsKey, storageArea: localStorage }),
  );
});

function fakePlayer() {
  settings.setSound("low");
  vi.spyOn(window, "requestIdleCallback").mockReturnValue(1);
  vi.spyOn(window, "cancelIdleCallback").mockImplementation(() => {});
  const starts = vi.fn<(when: number, offset: number, duration: number) => void>();
  const stops = vi.fn<() => void>();
  const gains: { value: number }[] = [];
  const audio = {
    state: "suspended",
    currentTime: 10,
    addEventListener: () => {},
    resume: vi.fn<() => Promise<void>>(async () => {
      audio.state = "running";
    }),
    decodeAudioData: vi.fn<() => Promise<{ duration: number }>>(async () => ({ duration: 0.25 })),
    createBufferSource: () => ({
      connect: (gain: unknown) => gain,
      addEventListener: () => {},
      start: starts,
      stop: stops,
    }),
    createGain: () => {
      const gain = { value: 0 };
      gains.push(gain);
      return { gain, connect: () => {} };
    },
  };
  const open = vi.fn<() => AudioContext>(() => audio as unknown as AudioContext);
  const player = createPlayer(open);
  const fetchAudio = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response("音"));
  onTestFinished(player.listen());
  return { player, audio, open, fetchAudio, starts, stops, gains };
}

test("音源は一度だけ先読みし、操作後にデコードして終局音を着手音の後に予約する", async () => {
  const { player, audio, open, fetchAudio, starts, stops, gains } = fakePlayer();
  player.play(["move"]);
  expect(open).not.toHaveBeenCalled();
  expect(fetchAudio).not.toHaveBeenCalled();
  player.prepare();
  player.prepare();
  expect(fetchAudio.mock.calls).toEqual([[soundUrls.move, undefined]]);
  expect(audio.decodeAudioData).not.toHaveBeenCalled();
  expect(open).not.toHaveBeenCalled();
  document.dispatchEvent(new Event("pointerdown"));
  expect(starts).not.toHaveBeenCalled();
  await expect.poll(() => audio.decodeAudioData.mock.calls.length).toBe(6);
  expect(fetchAudio).toHaveBeenCalledTimes(6);
  player.play(["move", "end"]);
  expect(starts.mock.calls).toEqual([
    [10, 0, 0.25],
    [10.25, 0, 0.25],
  ]);
  expect(gains.map((gain) => gain.value)).toEqual([0.25, 0.25]);

  player.play(["clock"], 100);
  expect(starts).toHaveBeenLastCalledWith(10, 0, 0.1);
  player.stopClock();
  expect(stops).toHaveBeenCalledTimes(1);

  settings.setSound("off");
  expect(stops).toHaveBeenCalledTimes(3);
  player.play(["move"]);
  expect(starts).toHaveBeenCalledTimes(3);

  audio.state = "interrupted";
  document.dispatchEvent(new Event("keydown"));
  expect(open).toHaveBeenCalledOnce();
  expect(audio.resume).toHaveBeenCalledTimes(2);
});

test.each(["pointerup", "click"])("%s でも先読みせずに音声を有効にする", async (event) => {
  const { player, audio, open, fetchAudio } = fakePlayer();
  document.dispatchEvent(new Event(event));
  expect(open).toHaveBeenCalledOnce();
  expect(audio.resume).toHaveBeenCalledOnce();
  expect(fetchAudio).not.toHaveBeenCalled();

  player.prepare();
  await expect.poll(() => audio.decodeAudioData.mock.calls.length).toBe(1);
  expect(fetchAudio).toHaveBeenCalledTimes(1);
});

test("盤が着手音の準備より先に出ても、準備のあとのアイドルで残りを読む", () => {
  const { player, fetchAudio } = fakePlayer();
  vi.spyOn(document, "readyState", "get").mockReturnValue("complete");
  const idle = vi.mocked(window.requestIdleCallback);
  player.prepareRest();
  expect(idle).not.toHaveBeenCalled();
  expect(fetchAudio).not.toHaveBeenCalled();
  player.prepare();
  expect(fetchAudio.mock.calls).toEqual([[soundUrls.move, undefined]]);
  expect(idle).toHaveBeenCalledOnce();
  idle.mock.calls[0]![0]({ didTimeout: false, timeRemaining: () => 10 });
  expect(fetchAudio).toHaveBeenCalledTimes(6);
});

test("盤が出たと知らされるまでは、load のあとも残りを読まない", () => {
  const { player, fetchAudio } = fakePlayer();
  vi.spyOn(document, "readyState", "get").mockReturnValue("complete");
  const idle = vi.mocked(window.requestIdleCallback);
  player.prepare();
  window.dispatchEvent(new Event("load"));
  expect(idle).not.toHaveBeenCalled();
  expect(fetchAudio.mock.calls).toEqual([[soundUrls.move, undefined]]);
});

test("盤が出たあと、load 後のアイドルで残りを指定順に一度だけ読み込む", () => {
  const { player, open, fetchAudio } = fakePlayer();
  const state = vi.spyOn(document, "readyState", "get").mockReturnValue("loading");
  const idle = vi.mocked(window.requestIdleCallback);
  player.prepare();
  player.prepareRest();
  player.prepareRest();
  expect(idle).not.toHaveBeenCalled();
  state.mockReturnValue("complete");
  window.dispatchEvent(new Event("load"));
  expect(idle).toHaveBeenCalledOnce();
  expect(idle).toHaveBeenCalledWith(expect.any(Function), { timeout: 3000 });
  expect(fetchAudio).toHaveBeenCalledTimes(1);
  idle.mock.calls[0]![0]({ didTimeout: false, timeRemaining: () => 10 });
  expect(fetchAudio.mock.calls.slice(1)).toEqual(
    [soundUrls.join, soundUrls.cpu, soundUrls.start, soundUrls.end, soundUrls.clock].map((url) => [
      url,
      { priority: "low" },
    ]),
  );
  expect(open).not.toHaveBeenCalled();
  document.dispatchEvent(new Event("click"));
  expect(fetchAudio).toHaveBeenCalledTimes(6);
});

test("最初の着手音はデコードが終わった時点で一度だけ鳴らす", async () => {
  const { player, audio, starts } = fakePlayer();
  const decoded = Promise.withResolvers<{ duration: number }>();
  audio.decodeAudioData.mockReturnValue(decoded.promise);
  player.prepare();
  player.play(["move"]);
  document.dispatchEvent(new Event("click"));
  player.play(["move"]);
  expect(starts).not.toHaveBeenCalled();
  await expect.poll(() => audio.decodeAudioData.mock.calls.length).toBe(6);
  decoded.resolve({ duration: 0.25 });
  await expect.poll(() => starts.mock.calls.length).toBe(1);
});

test.each([
  ["最後の音量で一度だけ鳴らす", "high", 100, [1]],
  ["オフを選んだら鳴らさない", "off", 100, []],
  ["1.5 秒が過ぎたら鳴らさない", "high", 1500, []],
] as const)("デコード待ちの試し聞きは%s", async (_description, level, elapsed, expected) => {
  const { player, audio, starts, gains } = fakePlayer();
  const now = vi.spyOn(performance, "now").mockReturnValue(1000);
  const decoded = Promise.withResolvers<{ duration: number }>();
  audio.decodeAudioData.mockReturnValue(decoded.promise);
  player.prepare();
  document.dispatchEvent(new Event("click"));
  player.preview("low");
  player.preview(level);
  expect(starts).not.toHaveBeenCalled();
  await expect.poll(() => audio.decodeAudioData.mock.calls.length).toBe(6);
  now.mockReturnValue(1000 + elapsed);
  decoded.resolve({ duration: 0.25 });
  await decoded.promise;
  expect(gains.map((gain) => gain.value)).toEqual(expected);
  expect(starts).toHaveBeenCalledTimes(expected.length);
});

test("音を切っている間は残りを読まず、試し聞きか音を入れたあとの操作で読む", () => {
  const { player, fetchAudio } = fakePlayer();
  settings.setSound("off");
  player.prepare();
  player.prepareRest();
  vi.mocked(window.requestIdleCallback).mock.calls[0]![0]({
    didTimeout: false,
    timeRemaining: () => 10,
  });
  document.dispatchEvent(new Event("pointerdown"));
  expect(fetchAudio).toHaveBeenCalledOnce();
  player.preview("medium");
  expect(fetchAudio).toHaveBeenCalledTimes(6);
  document.dispatchEvent(new Event("pointerdown"));
  expect(fetchAudio).toHaveBeenCalledTimes(6);
});
