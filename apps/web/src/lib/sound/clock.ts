const warningMs = 5000;

export type ClockTurn = { version: string; seat: number; remaining: number };
export type ClockState = { version: string; seat: number; warned: boolean };

export function clockWarning(
  previous: ClockState | undefined,
  turn: ClockTurn | undefined,
  baseline: boolean,
): { state?: ClockState; stop: boolean; duration?: number } {
  const same = !!previous && previous.version === turn?.version && previous.seat === turn.seat;
  const stop = !!previous && (baseline || !same);
  if (!turn) return { stop };
  const low = turn.remaining <= warningMs;
  const warned = !baseline && same && previous.warned;
  return {
    stop,
    state: { version: turn.version, seat: turn.seat, warned: warned || low },
    duration: low && turn.remaining > 0 && !warned && !baseline ? turn.remaining : undefined,
  };
}
