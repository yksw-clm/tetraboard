import type { TimeControl } from "@tetraboard/game-core";

export function clockLabel({ mainMs, byoyomiMs }: TimeControl): string {
  const main = `${mainMs / 60_000}分`;
  const byoyomi = `秒読み${byoyomiMs / 1000}秒`;
  if (byoyomiMs === 0) return `${main}・切れ負け`;
  return mainMs === 0 ? byoyomi : `${main}＋${byoyomi}`;
}
