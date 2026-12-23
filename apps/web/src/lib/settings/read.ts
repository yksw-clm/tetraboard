export const settingsKey = "tetraboard:settings";
export type SoundLevel = "off" | "low" | "medium" | "high";
export const defaultSound = "medium";

export function readSound(raw: string | null): SoundLevel {
  const { sound } = readSettings(raw);
  if (sound === "off" || sound === "low" || sound === "medium" || sound === "high") return sound;
  return defaultSound;
}

export function readRoomNotice(raw: string | null): boolean {
  return readSettings(raw).roomNotice === true;
}

function readSettings(raw: string | null): Record<string, unknown> {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (saved && typeof saved === "object" && !Array.isArray(saved))
      return saved as Record<string, unknown>;
  } catch {
    // 読めない保存値は既定に戻す。
  }
  return {};
}

/**
 * 保存してある JSON の知らない項目を残したまま、効果音だけを書き換えた JSON を返す。
 * 新しい版で項目が増えても、古い版のタブが保存し直したときに消さないため。読めない値は捨てる。
 */
export function writeSound(raw: string | null, sound: SoundLevel): string {
  return JSON.stringify({ ...readSettings(raw), sound });
}

export function writeRoomNotice(raw: string | null, roomNotice: boolean): string {
  return JSON.stringify({ ...readSettings(raw), roomNotice });
}
