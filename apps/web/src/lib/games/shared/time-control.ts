export function timeOptionLabel(kind: "main" | "byoyomi", milliseconds: number): string {
  if (milliseconds === 0) return "なし";
  return kind === "main" ? `${milliseconds / 60_000}分` : `${milliseconds / 1_000}秒`;
}
