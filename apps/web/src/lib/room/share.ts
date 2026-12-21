import type { RoomSnapshot } from "@tetraboard/realtime-api";

export function shareText(roomName: string, gameName: string): string {
  return `「${roomName}」で${gameName}をしよう！`;
}

export function shareNote(status: RoomSnapshot["status"], allSeated: boolean): string | undefined {
  if (status === "playing") return "対局中のため、今は観戦だけできます。";
  if (status === "waiting" && allSeated) return "席が埋まっているため、今は観戦だけできます。";
  if (status === "finished") return "対局は終わりました。";
}
