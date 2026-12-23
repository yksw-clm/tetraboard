import {
  defaultSound,
  readRoomNotice,
  readSound,
  settingsKey,
  writeRoomNotice,
  writeSound,
  type SoundLevel,
} from "./read";

let sound = $state<SoundLevel>();
let roomNotice = $state(false);
let saveFailed = $state(false);
let previous: Exclude<SoundLevel, "off"> = defaultSound;
const muteListeners = new Set<() => void>();

function apply(value: SoundLevel) {
  sound = value;
  if (value === "off") {
    for (const mute of muteListeners) mute();
  } else previous = value;
}

function applySaved(raw: string | null) {
  roomNotice = readRoomNotice(raw);
  apply(readSound(raw));
}

export function loadSettings() {
  if (typeof window === "undefined" || sound !== undefined) return;
  try {
    applySaved(window.localStorage.getItem(settingsKey));
  } catch {
    apply(defaultSound);
  }
  window.addEventListener("storage", (event) => {
    if (event.key !== null && event.key !== settingsKey) return;
    try {
      if (event.storageArea !== window.localStorage) return;
      applySaved(event.newValue);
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
  save((raw) => writeSound(raw, value));
}

function save(write: (raw: string | null) => string) {
  try {
    const { localStorage } = window;
    localStorage.setItem(settingsKey, write(localStorage.getItem(settingsKey)));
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
  get roomNotice() {
    return roomNotice;
  },
  setRoomNotice(value: boolean) {
    if (typeof window === "undefined") return;
    loadSettings();
    roomNotice = value;
    save((raw) => writeRoomNotice(raw, value));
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
