import { bookData } from "./book-data.ts";

type Entry = { check: number; moves: Uint16Array; weights: Uint8Array };

// 局面の鍵（探索用の盤の hash）→ 手と重み。checkHash で取り違えを防ぐ。
let table: Map<number, Entry> | null = null;
function load(): Map<number, Entry> {
  const bytes = Uint8Array.from(atob(bookData), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const map = new Map<number, Entry>();
  let offset = 0;
  while (offset < bytes.length) {
    const hash = view.getInt32(offset, true);
    const check = view.getInt32(offset + 4, true);
    const count = bytes[offset + 8]!;
    offset += 9;
    const moves = new Uint16Array(count);
    const weights = new Uint8Array(count);
    for (let i = 0; i < count; i++) {
      moves[i] = view.getUint16(offset, true);
      weights[i] = bytes[offset + 2]!;
      offset += 3;
    }
    map.set(hash, { check, moves, weights });
  }
  return map;
}

/** 定跡の手を重みに比べて選ぶ。合法な手がなければ null。 */
export function bookMove(
  hash: number,
  checkHash: number,
  legal: ReadonlySet<number>,
  random: () => number,
): number | null {
  table ??= load();
  const entry = table.get(hash);
  if (!entry || entry.check !== checkHash) return null;
  let total = 0;
  for (let i = 0; i < entry.moves.length; i++)
    if (legal.has(entry.moves[i]!)) total += entry.weights[i]!;
  if (total === 0) return null;
  let remaining = random() * total;
  for (let i = 0; i < entry.moves.length; i++) {
    if (!legal.has(entry.moves[i]!)) continue;
    remaining -= entry.weights[i]!;
    if (remaining < 0) return entry.moves[i]!;
  }
  for (let i = entry.moves.length - 1; i >= 0; i--)
    if (legal.has(entry.moves[i]!)) return entry.moves[i]!;
  return null;
}
