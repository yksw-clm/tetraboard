import { expect, onTestFinished, test, vi } from "vitest";
import { settingsKey } from "#lib/settings/read.ts";
import { settings } from "#lib/settings/settings.svelte.ts";
import { audioUnlock } from "./unlock";

test("プレーヤーを読む前の操作で解錠し、受け継いだ音を非表示と消音で止める", async () => {
  const saved = localStorage.getItem(settingsKey);
  settings.setSound("low");
  onTestFinished(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    if (saved === null) localStorage.removeItem(settingsKey);
    else localStorage.setItem(settingsKey, saved);
    window.dispatchEvent(
      new StorageEvent("storage", { key: settingsKey, newValue: saved, storageArea: localStorage }),
    );
  });

  const start = vi.fn<() => void>();
  const stop = vi.fn<() => void>();
  const audio = Object.assign(new EventTarget(), {
    state: "suspended",
    currentTime: 0,
    resume: vi.fn<() => Promise<void>>(async () => {
      audio.state = "running";
    }),
    decodeAudioData: vi.fn<() => Promise<{ duration: number }>>(async () => ({ duration: 1 })),
    createBufferSource: () => ({
      connect: (gain: unknown) => gain,
      addEventListener: () => {},
      start,
      stop,
    }),
    createGain: () => ({ gain: { value: 0 }, connect: () => {} }),
  });
  const open = vi.fn<() => typeof audio>(function () {
    return audio;
  });
  vi.stubGlobal("AudioContext", open);
  const fetchAudio = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async () => new Response("音"));
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  onTestFinished(audioUnlock.listen());

  document.dispatchEvent(new Event("pointerdown"));
  expect(open).toHaveBeenCalledOnce();
  expect(audio.resume).toHaveBeenCalledOnce();
  expect(fetchAudio).not.toHaveBeenCalled();

  const { soundPlayer } = await import("./player");
  soundPlayer.prepare();
  soundPlayer.play(["move"]);
  await expect.poll(() => start.mock.calls.length).toBe(1);
  expect(audio.decodeAudioData).toHaveBeenCalledOnce();
  expect(open).toHaveBeenCalledOnce();

  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  expect(stop).toHaveBeenCalledOnce();

  visibility.mockReturnValue("visible");
  soundPlayer.play(["move"]);
  expect(start).toHaveBeenCalledTimes(2);
  settings.setSound("off");
  expect(stop).toHaveBeenCalledTimes(2);
});
