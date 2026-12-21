export const settingsKey = "tetraboard:settings";
export type SoundLevel = "off" | "low" | "medium" | "high";
export const defaultSound = "medium";

export function readSound(raw: string | null): SoundLevel {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (saved && typeof saved === "object" && "sound" in saved) {
      const { sound } = saved;
      if (sound === "off" || sound === "low" || sound === "medium" || sound === "high")
        return sound;
    }
  } catch {
    // 読めない保存値は既定に戻す。
  }
  return defaultSound;
}

/**
 * 保存してある JSON の知らない項目を残したまま、効果音だけを書き換えた JSON を返す。
 * 新しい版で項目が増えても、古い版のタブが保存し直したときに消さないため。読めない値は捨てる。
 */
export function writeSound(raw: string | null, sound: SoundLevel): string {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "null");
  } catch {
    saved = null;
  }
  const base = saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {};
  return JSON.stringify({ ...base, sound });
}
