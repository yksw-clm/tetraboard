import { defeat, finish } from "./results.ts";
import { handPieceKinds, sides, type ShogiState } from "./types.ts";
export function positionKey(state: ShogiState): string {
  return JSON.stringify([
    state.board.map((r) => r.map((p) => (p ? [p.side, p.kind, p.promoted] : null))),
    sides.map((s) => handPieceKinds.map((k) => state.hands[s][k])),
    state.turn,
  ]);
}
export function recordPosition(state: ShogiState): ShogiState {
  if (state.status === "finished") return state;
  const key = positionKey(state),
    prior = state.repetitions[key];
  const entry = {
    count: (prior?.count ?? 0) + 1,
    nonChecks: prior?.nonChecks ?? { ...state.nonChecks },
  };
  const next: ShogiState = { ...state, repetitions: { ...state.repetitions, [key]: entry } };
  if (entry.count < 4) return next;
  // 一方だけが王手を続けたときに、その側を負けにする。両者とも王手を続けたときは、
  // 本来の規則に定めがないので、どちらも負けにせず普通の千日手にする（旧版は先手の負け。ADR 0023）。
  const perpetuals = sides.filter((s) => state.nonChecks[s] === entry.nonChecks[s]);
  const perpetual = perpetuals.length === 1 ? perpetuals[0] : undefined;
  return perpetual
    ? defeat(next, perpetual, "perpetual_check")
    : finish(next, { winner: null, reason: "repetition" });
}
