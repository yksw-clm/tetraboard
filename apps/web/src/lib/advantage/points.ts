import type { Advantage } from "./protocol";

export function advantageLabel(score: number): string {
  const stones = Math.round(Math.abs(score));
  return stones === 0 ? "互角" : `${score > 0 ? "黒" : "白"} +${stones}`;
}

export function advantageHeight(score: number): number {
  return Math.tanh(score / 24) / Math.tanh(64 / 24);
}

const swingThreshold = 0.39;

export function advantageGraphLabel(
  points: readonly (Advantage | null)[],
  total: number,
  failed: boolean,
) {
  const count = points.length;
  const last = points.findLast((point) => point !== null);
  const ending = last ? `。最後の値は${advantageLabel(last.score)}` : "";
  if (failed) return `形勢の線。計算できた局面は ${count} / ${total}${ending}`;
  if (count < total) return `形勢の線。計算中 ${count} / ${total} 局面${ending}`;
  return `形勢の線。${total} 局面${ending}`;
}

export function advantageSwings(points: readonly (Advantage | null)[]) {
  const swings: { step: number; change: number; distance: number }[] = [];
  for (let step = 1; step < points.length; step++) {
    const before = points[step - 1];
    const after = points[step];
    if (!before || !after || before.exact !== after.exact) continue;
    const change = after.score - before.score;
    const distance = Math.abs(advantageHeight(after.score) - advantageHeight(before.score));
    if (distance >= swingThreshold) swings.push({ step, change, distance });
  }
  return swings
    .toSorted((a, b) => b.distance - a.distance || a.step - b.step)
    .slice(0, 5)
    .toSorted((a, b) => a.step - b.step)
    .map(({ step, change }) => ({ step, change }));
}
