import { parseRoomName } from "@tetraboard/realtime-api";

const segmenter = new Intl.Segmenter("ja", { granularity: "grapheme" });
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

export function parseDisplayName(value: unknown): string | null {
  const name = parseRoomName(value);
  return name !== null && nameLength(name) <= 10 ? name : null;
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
