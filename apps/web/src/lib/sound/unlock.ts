import { settings } from "#lib/settings/settings.svelte.ts";

const unlockEvents = ["pointerdown", "pointerup", "click", "keydown"];

type Playback = {
  loadDeferred: () => void;
  attach: (audio: AudioContext) => void;
  flushPending: () => void;
  mute: () => void;
};

export function createAudioUnlock(openContext = () => new AudioContext()) {
  let context: AudioContext | undefined;
  let playback: Playback | undefined;

  function unlock() {
    playback?.loadDeferred();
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
        playback?.attach(context);
      }
      if (context.state !== "running") {
        void context.resume().then(
          () => playback?.flushPending(),
          () => {},
        );
      }
    } catch {
      // 音を使えない環境でも操作を続ける。
    }
  }

  function mute() {
    playback?.mute();
  }

  function visibility() {
    if (document.visibilityState !== "visible") mute();
  }

  return {
    setPlayback(player: Playback) {
      playback = player;
      if (context) player.attach(context);
    },
    listen() {
      for (const event of unlockEvents) document.addEventListener(event, unlock, true);
      document.addEventListener("visibilitychange", visibility);
      const unsubscribe = settings.onMute(mute);
      return () => {
        mute();
        unsubscribe();
        for (const event of unlockEvents) document.removeEventListener(event, unlock, true);
        document.removeEventListener("visibilitychange", visibility);
      };
    },
  };
}

export const audioUnlock = createAudioUnlock();
