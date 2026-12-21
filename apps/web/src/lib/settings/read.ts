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
