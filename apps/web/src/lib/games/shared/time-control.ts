import type { TimeControl } from "@tetraboard/game-core";

export function timeOptionLabel(kind: "main" | "byoyomi", milliseconds: number): string {
  if (milliseconds === 0) return "なし";
  return kind === "main" ? `${milliseconds / 60_000}分` : `${milliseconds / 1_000}秒`;
}

export function clockText({ mainMs, byoyomiMs }: TimeControl): string {
  if (mainMs === 0) return `一手 ${timeOptionLabel("byoyomi", byoyomiMs)}`;
  const main = timeOptionLabel("main", mainMs);
  if (byoyomiMs === 0) return `${main}・切れ負け`;
  return `${main}＋秒読み${timeOptionLabel("byoyomi", byoyomiMs)}`;
}
