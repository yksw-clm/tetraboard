import type { RoomSnapshot } from "@tetraboard/realtime-api";

/**
 * X と端末の共有で送る文。ルーム名は入れない（既定のルーム名に作った人の表示名が入るため。ADR 0075）。
 */
export function shareText(gameName: string, rated: boolean, tournament = false): string {
  if (tournament) return `${gameName}の大会を観戦できます。ブラウザですぐ見られます。`;
  if (rated) return `${gameName}のレート戦を観戦できます。ブラウザですぐ見られます。`;
  return `${gameName}の相手を募集中！ブラウザですぐ遊べます。`;
}

export function shareNote(
  status: RoomSnapshot["status"],
  allSeated: boolean,
  fixedSeats: boolean,
): string | undefined {
  if (status === "finished") return "対局は終わりました。";
  if (fixedSeats) return;
  if (status === "playing") return "対局中のため、今は観戦だけできます。";
  if (status === "waiting" && allSeated) return "席が埋まっているため、今は観戦だけできます。";
}
