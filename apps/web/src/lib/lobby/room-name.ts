import { parseRoomName } from "@tetraboard/realtime-api";
import type { Account } from "#lib/auth.ts";

export function displayName(state: Account["state"]): string {
  return state === "member" ? "プレイヤー" : "ゲスト";
}

export function defaultRoomName(state: Account["state"]): string {
  return `${displayName(state)}の部屋`;
}

export function isBlankRoomName(name: unknown): boolean {
  return name === undefined || (typeof name === "string" && name.trim() === "");
}

export function validRoomName(name: string): boolean {
  return isBlankRoomName(name) || parseRoomName(name) !== null;
}
