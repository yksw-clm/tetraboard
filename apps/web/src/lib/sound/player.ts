import type { SoundLevel } from "#lib/settings/read.ts";
import { settings } from "#lib/settings/settings.svelte.ts";
import { soundUrls, type SoundName } from "./assets";

const unlockEvents = ["pointerdown", "pointerup", "click", "keydown"];
const soundWaitMs = 1500;
const idleTimeoutMs = 3000;
const deferredSounds = ["join", "cpu", "start", "end", "clock"] as const;
const volumes = { low: 0.25, medium: 0.55, high: 1 };

async function fetchFile(url: string, options?: RequestInit) {
  try {
    const response = await fetch(url, options);
    if (response.ok) return await response.arrayBuffer();
  } catch {
    // 読み込めなかった音は鳴らさない。
  }
}

export function createPlayer(openContext: () => AudioContext = () => new AudioContext()) {
  let context: AudioContext | undefined;
  const buffers = new Map<SoundName, AudioBuffer>();
  const active = new Map<AudioBufferSourceNode, SoundName>();

  const files = new Map<SoundName, Promise<ArrayBuffer | undefined>>();
  let pendingMove: { until: number; names: readonly SoundName[] } | undefined;
  let pendingPreview: { level: Exclude<SoundLevel, "off">; until: number } | undefined;

  async function decode(
    audio: AudioContext,
    name: SoundName,
    file: Promise<ArrayBuffer | undefined>,
  ) {
    try {
      const data = await file;
      if (data) buffers.set(name, await audio.decodeAudioData(data));
    } catch {
      // デコードできなかった音は鳴らさない。
    } finally {
      files.delete(name);
      if (name === "move") flushPending();
    }
  }

  function decodeFiles(audio: AudioContext) {
    for (const [name, file] of files) void decode(audio, name, file);
  }

  function load(name: SoundName, options?: RequestInit) {
    const file = fetchFile(soundUrls[name], options);
    files.set(name, file);
    if (context) void decode(context, name, file);
  }

  let prepared = false;
  let loadedDeferred = false;
  let restWanted = false;
  let cancelDeferred: (() => void) | undefined;

  // 音を切っている人には残りを読まない。音を入れたあとの試し聞きか操作で読む。
  function loadDeferred(level: SoundLevel | undefined = settings.sound) {
    if (!prepared || loadedDeferred || level === "off") return;
    loadedDeferred = true;
    cancelDeferred?.();
    cancelDeferred = undefined;
    for (const name of deferredSounds) load(name, { priority: "low" });
  }

  function waitForIdle() {
    if (window.requestIdleCallback) {
      const id = window.requestIdleCallback(() => loadDeferred(), { timeout: idleTimeoutMs });
      cancelDeferred = () => window.cancelIdleCallback(id);
    } else {
      const id = window.setTimeout(() => loadDeferred(), idleTimeoutMs);
      cancelDeferred = () => window.clearTimeout(id);
    }
  }

  /** 着手音だけを先に読む。残りは prepareRest のあとのアイドルか、最初の操作で読む。 */
  function prepare() {
    if (prepared) return;
    prepared = true;
    load("move");
    if (restWanted) prepareRest();
  }

  /** 盤が出たあと（設定のページでは開いたとき）に呼ぶ。load のあとのアイドルで残りを読む。 */
  function prepareRest() {
    // 盤が先に出たら、着手音を読み始めてから残りを読む。
    restWanted = true;
    if (!prepared || loadedDeferred || cancelDeferred) return;
    if (document.readyState === "complete") waitForIdle();
    else {
      window.addEventListener("load", waitForIdle, { once: true });
      cancelDeferred = () => window.removeEventListener("load", waitForIdle);
    }
  }

  function stop(clockOnly = false) {
    for (const [source, name] of active) {
      if (clockOnly && name !== "clock") continue;
      active.delete(source);
      try {
        source.stop();
      } catch {
        // すでに止まった音はそのままにする。
      }
    }
  }

  function unlock() {
    loadDeferred();
    try {
      if (!context) {
        const { audioSession } = navigator as Navigator & {
          audioSession?: { type: string };
        };
        try {
          if (audioSession) audioSession.type = "ambient";
        } catch {
          // 消音設定を扱えない環境でも再生を試す。
        }
        context = openContext();
        context.addEventListener("statechange", stateChanged);
        decodeFiles(context);
      }
      if (context.state !== "running") void context.resume().then(flushPending, () => {});
    } catch {
      // 音を使えない環境でも操作を続ける。
    }
  }

  function stateChanged() {
    if (context?.state === "running") flushPending();
    else stop();
  }

  function flushPending() {
    flushPreview();
    const audio = context;
    if (!pendingMove) return;
    if (performance.now() >= pendingMove.until || document.visibilityState !== "visible") {
      pendingMove = undefined;
      return;
    }
    if (audio?.state !== "running" || files.has("move")) return;
    const { names } = pendingMove;
    pendingMove = undefined;
    const level = settings.sound;
    if (level && level !== "off") playSounds(audio, level, names);
  }

  function cancelPreview() {
    pendingPreview = undefined;
  }

  function flushPreview() {
    if (!pendingPreview) return;
    if (performance.now() >= pendingPreview.until || document.visibilityState !== "visible") {
      cancelPreview();
      return;
    }
    if (context?.state !== "running" || !buffers.has("move")) return;
    const { level } = pendingPreview;
    cancelPreview();
    playSounds(context, level, ["move"]);
  }

  function preview(level: SoundLevel) {
    cancelPreview();
    if (level === "off" || document.visibilityState !== "visible") return;
    loadDeferred(level);
    pendingPreview = { level, until: performance.now() + soundWaitMs };
    flushPreview();
  }

  function play(names: readonly SoundName[], clockMs?: number) {
    if (names.length === 0) return;
    const audio = context;
    const level = settings.sound;
    if (!audio || !level || level === "off" || document.visibilityState !== "visible") return;
    if (
      names.includes("move") &&
      (files.has("move") || (audio.state !== "running" && buffers.has("move")))
    ) {
      pendingMove = {
        until: performance.now() + soundWaitMs,
        names: names.filter((name) => name === "move" || (name === "end" && buffers.has(name))),
      };
      names = names.filter((name) => name !== "move" && name !== "end");
    }
    if (audio.state === "running") playSounds(audio, level, names, clockMs);
  }

  function playSounds(
    audio: AudioContext,
    level: Exclude<SoundLevel, "off">,
    names: readonly SoundName[],
    clockMs?: number,
  ) {
    const now = audio.currentTime;
    let moveEnd = now;
    for (const name of names) {
      const buffer = buffers.get(name);
      if (!buffer) continue;
      const start = name === "end" ? moveEnd : now;
      const duration =
        clockMs === undefined ? buffer.duration : Math.min(buffer.duration, clockMs / 1000, 5);
      try {
        const source = audio.createBufferSource();
        const gain = audio.createGain();
        source.buffer = buffer;
        gain.gain.value = volumes[level];
        source.connect(gain).connect(audio.destination);
        source.addEventListener(
          "ended",
          () => {
            active.delete(source);
            source.disconnect();
            gain.disconnect();
          },
          { once: true },
        );
        source.start(start, 0, duration);
        active.set(source, name);
        if (name === "move") moveEnd = start + duration;
      } catch {
        // 再生できなかった音を後から鳴らさない。
      }
    }
  }

  function mute() {
    pendingMove = undefined;
    cancelPreview();
    stop();
  }

  function visibility() {
    if (document.visibilityState !== "visible") mute();
  }

  function listen() {
    for (const event of unlockEvents) document.addEventListener(event, unlock, true);
    document.addEventListener("visibilitychange", visibility);
    const unsubscribe = settings.onMute(mute);
    return () => {
      mute();
      unsubscribe();
      for (const event of unlockEvents) document.removeEventListener(event, unlock, true);
      document.removeEventListener("visibilitychange", visibility);
    };
  }

  return {
    prepare,
    prepareRest,
    play,
    preview,
    cancelPreview,
    listen,
    stopClock: () => stop(true),
  };
}

export const soundPlayer = createPlayer();
