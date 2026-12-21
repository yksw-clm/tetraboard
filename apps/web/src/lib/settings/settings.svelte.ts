import { defaultSound, readSound, settingsKey, writeSound, type SoundLevel } from "./read";

let sound = $state<SoundLevel>();
let saveFailed = $state(false);
let previous: Exclude<SoundLevel, "off"> = defaultSound;
const muteListeners = new Set<() => void>();

function apply(value: SoundLevel) {
  sound = value;
  if (value === "off") {
    for (const mute of muteListeners) mute();
  } else previous = value;
}

export function loadSettings() {
  if (typeof window === "undefined" || sound !== undefined) return;
  try {
    apply(readSound(window.localStorage.getItem(settingsKey)));
  } catch {
    apply(defaultSound);
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== settingsKey) return;
    try {
      if (event.storageArea !== window.localStorage) return;
      apply(readSound(event.newValue));
      saveFailed = false;
    } catch {
      // このタブの設定を使い続ける。
    }
  });
}

function setSound(value: SoundLevel) {
  if (typeof window === "undefined") return;
  loadSettings();
  apply(value);
  try {
    const { localStorage } = window;
    localStorage.setItem(settingsKey, writeSound(localStorage.getItem(settingsKey), value));
    saveFailed = false;
  } catch {
    saveFailed = true;
  }
}

export const settings = {
  get sound() {
    return sound;
  },
  get saveFailed() {
    return saveFailed;
  },
  setSound,
  toggleSound() {
    loadSettings();
    setSound(sound === "off" ? previous : "off");
  },
  onMute(listener: () => void) {
    muteListeners.add(listener);
    return () => muteListeners.delete(listener);
  },
};
