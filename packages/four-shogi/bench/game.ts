import { seededRandom } from "@tetraboard/game-core";
import { fourShogi, type FourShogiState, type FourShogiView } from "../src/index.ts";
import type { CpuLevel } from "../src/cpu/choose.ts";
import { sides, teamForSide, type GameMode } from "../src/engine/types.ts";

type Turn = { view: FourShogiView; seat: number };

export function* play(
  mode: GameMode,
  restricted: boolean,
  seed: number,
  limit: number,
  levelFor: (seat: number) => CpuLevel,
): Generator<Turn, FourShogiState> {
  return yield* playWithCpu(mode, restricted, seed, limit, (view, seat, random) =>
    fourShogi.cpu!.choose(view, seat, levelFor(seat), random),
  );
}

export function* playWithCpu(
  mode: GameMode,
  restricted: boolean,
  seed: number,
  limit: number,
  choose: (
    view: FourShogiView,
    seat: number,
    random: () => number,
  ) => ReturnType<NonNullable<typeof fourShogi.cpu>["choose"]>,
): Generator<Turn, FourShogiState> {
  const random = seededRandom(seed);
  const context = { now: 0, random };
  const initial = fourShogi.initialState(
    {
      ...fourShogi.defaultSettings,
      mode,
      threePlayerAttackProhibited: restricted,
    },
    4,
  );
  // 席と方角を固定し、対戦する側を局ごとに回す。
  let state = fourShogi.apply(initial, { type: "started", at: 0, sides });
  while (state.status === "playing" && state.moveNumber < limit) {
    const seat = sides.indexOf(state.turn);
    const view = fourShogi.view(state, { kind: "seat", seat });
    yield { view, seat };
    const action = choose(view, seat, random);
    if (!action) throw new Error(`No CPU action at seed ${seed}, ply ${state.moveNumber}`);
    const decision = fourShogi.decide(state, seat, action, context);
    if (!decision.ok) throw new Error(`Seed ${seed}, ply ${state.moveNumber}: ${decision.reason}`);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  return state;
}

export function matchScore(state: FourShogiState, seat: number): number {
  const side = sides[seat]!;
  const { result } = state;
  if (result?.mode === "doubles") {
    return result.winner === null ? 0.5 : Number(result.winner === teamForSide(side));
  }
  if (result?.mode === "singles") {
    const first = result.standings.filter(({ rank }) => rank === 1);
    return first.some((entry) => entry.side === side) ? 1 / first.length : 0;
  }
  if (state.mode === "doubles") return 0.5;
  return state.eliminations.some((entry) => entry.side === side)
    ? 0
    : 1 / (sides.length - state.eliminations.length);
}
