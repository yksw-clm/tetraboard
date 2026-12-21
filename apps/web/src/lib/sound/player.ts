import type { SoundLevel } from "#lib/settings/read.ts";
import { settings } from "#lib/settings/settings.svelte.ts";
import { soundUrls, type SoundName } from "./assets";

const unlockEvents = ["pointerdown", "pointerup", "click", "keydown"];
const previewWaitMs = 1500;
const volumes = { low: 0.25, medium: 0.55, high: 1 };

async function fetchFile(url: string) {
  try {
    const response = await fetch(url);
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
      if (name === "move") flushPreview();
    }
  }

  function decodeFiles(audio: AudioContext) {
    for (const [name, file] of files) void decode(audio, name, file);
  }

  let prepared = false;
  function prepare() {
    if (prepared) return;
    prepared = true;
    for (const [name, url] of Object.entries(soundUrls)) {
      files.set(name as SoundName, fetchFile(url));
    }
    if (context) decodeFiles(context);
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
      if (context.state !== "running") void context.resume().then(flushPreview, () => {});
    } catch {
      // 音を使えない環境でも操作を続ける。
    }
  }

  function stateChanged() {
    if (context?.state === "running") flushPreview();
    else stop();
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
    pendingPreview = { level, until: performance.now() + previewWaitMs };
    flushPreview();
  }

  function play(names: readonly SoundName[], clockMs?: number) {
    if (names.length === 0) return;
    const audio = context;
    const level = settings.sound;
    if (
      audio?.state !== "running" ||
      !level ||
      level === "off" ||
      document.visibilityState !== "visible"
    )
      return;
    playSounds(audio, level, names, clockMs);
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

  return { prepare, play, preview, cancelPreview, listen, stopClock: () => stop(true) };
}

export const soundPlayer = createPlayer();
