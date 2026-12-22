// 1 通を 1,000 として数え、ミリ秒ごとの補充を整数で扱う。
const messageCost = 1_000;
const acceptCapacity = 20 * messageCost;
const closeCapacity = 60 * messageCost;

export interface MessageLimitState {
  readonly countedAt: number;
  readonly accept: number;
  readonly close: number;
}

export function countMessage(previous: MessageLimitState | undefined, now: number) {
  const countedAt = Math.max(previous?.countedAt ?? now, now);
  const elapsed = countedAt - (previous?.countedAt ?? now);
  const accept = Math.min(acceptCapacity, (previous?.accept ?? acceptCapacity) + elapsed * 2);
  const close = Math.min(closeCapacity, (previous?.close ?? closeCapacity) + elapsed * 4);
  return {
    state: {
      countedAt,
      accept: accept >= messageCost ? accept - messageCost : accept,
      close: close >= messageCost ? close - messageCost : close,
    },
    decision: close < messageCost ? "close" : accept < messageCost ? "reject" : "accept",
  } as const;
}
