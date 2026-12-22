import type { Advantage } from "./protocol";

export function advantageLabel(score: number): string {
  const stones = Math.round(Math.abs(score));
  return stones === 0 ? "互角" : `${score > 0 ? "黒" : "白"} +${stones}`;
}

export function advantageSwings(points: readonly (Advantage | null)[]) {
  const swings: { step: number; change: number }[] = [];
  for (let step = 1; step < points.length; step++) {
    const before = points[step - 1];
    const after = points[step];
    if (!before || !after) continue;
    const change = after.score - before.score;
    if (Math.abs(change) >= 10) swings.push({ step, change });
  }
  return swings
    .toSorted((a, b) => Math.abs(b.change) - Math.abs(a.change) || a.step - b.step)
    .slice(0, 5)
    .toSorted((a, b) => a.step - b.step);
}
