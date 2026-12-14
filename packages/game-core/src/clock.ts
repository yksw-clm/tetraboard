// 持ち時間と秒読みの部品。判断の理由は docs/adr/0004-clock.md にある。
//
// 手番のあるゲームが、自分の状態の中に入れて使う。時刻は出来事に書かれたものだけを使い、
// 今の時刻を自分で読まない。そのため、棋譜を再生すると時計も同じ値になる。

import type { Seat } from "./index.ts";

/** 時間の決まり。持ち時間を使い切ったあとは、1 手ごとに秒読みの時間だけ使える。 */
export interface TimeControl {
  /** 1 人あたりの持ち時間（ミリ秒）。使い切りで、増えない。 */
  readonly mainMs: number;
  /** 持ち時間を使い切ったあとの、1 手ごとの時間（ミリ秒）。使わなかった分は持ち越さない。 */
  readonly byoyomiMs: number;
}

export interface Clock {
  readonly timeControl: TimeControl;
  /** 席ごとの、残りの持ち時間（ミリ秒）。0 未満にはならない。 */
  readonly remainingMs: readonly number[];
  /** 今、時間が減っている席と、その手番が始まった時刻。止まっているときは null。 */
  readonly running: { readonly seat: Seat; readonly since: number } | null;
}

/** 持ち時間の上限。設定の入力ミスで極端な値が入るのを防ぐ。 */
const MAX_MS = 24 * 60 * 60 * 1000;

const isDuration = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= MAX_MS;

/**
 * 送られてきた時間の決まりを確かめる。正しくなければ null。
 * 持ち時間も秒読みも 0 だと、最初の手番がすぐ切れるので認めない。
 * 「1 分、3 分、5 分」のような選択肢は、画面と対局ルームの側で決める。
 */
export function parseTimeControl(input: unknown): TimeControl | null {
  if (typeof input !== "object" || input === null) return null;
  if (!("mainMs" in input) || !("byoyomiMs" in input)) return null;
  const { mainMs, byoyomiMs } = input;
  if (!isDuration(mainMs) || !isDuration(byoyomiMs)) return null;
  if (mainMs === 0 && byoyomiMs === 0) return null;
  return { mainMs, byoyomiMs };
}

/** 止まった時計を作る。全員が同じ持ち時間から始める。 */
export function createClock(timeControl: TimeControl, seatCount: number): Clock {
  return {
    timeControl,
    remainingMs: Array.from({ length: seatCount }, () => timeControl.mainMs),
    running: null,
  };
}

/** 動いている席の時計を止め、使った時間を持ち時間から引く。 */
export function stopClock(clock: Clock, at: number): Clock {
  if (clock.running === null) return clock;
  const { seat, since } = clock.running;
  const used = Math.max(0, at - since);
  const remaining = clock.remainingMs[seat] ?? 0;
  return {
    ...clock,
    remainingMs: clock.remainingMs.with(seat, Math.max(0, remaining - used)),
    running: null,
  };
}

/**
 * 手番を seat に渡す。前の席の時計を止めてから、seat の時計を at から動かす。
 * 同じ席に手番が戻ったとき（相手が自動パスしたときなど）も、1 手を終えた扱いにし、
 * 秒読みを最初から数え直す。
 */
export function passTurn(clock: Clock, seat: Seat, at: number): Clock {
  return { ...stopClock(clock, at), running: { seat, since: at } };
}

/** 動いている席の時間が切れる時刻。止まっていれば null。この時刻ちょうどで切れとする。 */
export function clockDeadline(clock: Clock): number | null {
  if (clock.running === null) return null;
  const { seat, since } = clock.running;
  return since + (clock.remainingMs[seat] ?? 0) + clock.timeControl.byoyomiMs;
}

/** at の時点で、動いている席の時間が切れているか。 */
export function isTimeUp(clock: Clock, at: number): boolean {
  const deadline = clockDeadline(clock);
  return deadline !== null && at >= deadline;
}
