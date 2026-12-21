import { parseRoomName } from "@tetraboard/realtime-api";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
export const deletedPlayerName = "退会したプレイヤー";
const reserved = new Set([
  "admin",
  "administrator",
  "root",
  "system",
  "support",
  "official",
  "staff",
  "moderator",
  "tetraboard",
  "guest",
  "player",
  "cpu",
  "account",
  "login",
  "api",
]);

export function nameLength(name: string): number {
  return Array.from(segmenter.segment(name.trim())).length;
}

/**
 * 未設定の名前と同じ形（「ゲスト」か「プレイヤー」のあとに英数字 4 字）か。
 * 人がこの形を名乗ると、未設定の人やゲストと見分けられなくなる（ADR 0062 決定 3）。全角も含めて断る。
 */
export function isDefaultNameShape(name: string): boolean {
  return /^(ゲスト|プレイヤー)[0-9a-z]{4}$/i.test(name.trim().normalize("NFKC"));
}

export function isReservedDisplayName(name: string): boolean {
  return isDefaultNameShape(name) || name.normalize("NFKC").trim() === deletedPlayerName;
}

export function parseDisplayName(value: unknown): string | null {
  const name = parseRoomName(value);
  return name !== null && nameLength(name) <= 10 && !isReservedDisplayName(name) ? name : null;
}

export function parseHandle(
  value: unknown,
): { handle: string | null } | { error: "invalid" | "reserved" } {
  if (value === null) return { handle: null };
  if (typeof value !== "string") return { error: "invalid" };
  const handle = value.trim().replace(/^@/, "").toLowerCase();
  if (value.trim() === "") return { handle: null };
  if (reserved.has(handle) || handle.startsWith("guest_")) return { error: "reserved" };
  return /^[a-z0-9_]{3,20}$/.test(handle) ? { handle } : { error: "invalid" };
}

export function defaultName(id: string, member: boolean): string {
  return (member ? "プレイヤー" : "ゲスト") + id.slice(-4);
}
