// CPU の同期探索中だけ有効。公開の判定関数には計測の引数を足さない。
let units = 0;
let limit: number | null = null;
export const workLimitReached = Symbol("work limit reached");

export function resetWork(): void {
  units = 0;
  limit = Infinity;
}

export function readWork(): number {
  return units;
}

export function setWorkLimit(value: number): void {
  limit = value;
}

export function stopCountingWork(): void {
  limit = null;
}

export function addWork(amount: number): void {
  if (limit === null) return;
  if (units + amount > limit) throw workLimitReached;
  units += amount;
}
