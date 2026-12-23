import { fourShogi, type FourShogiAction } from "../src/index.ts";
import actions from "./fixtures/knockout-actions.json";

/** 初期配置から 27 手目で席 0 が詰ませ、そのあと投了で終局する。 */
export function knockoutKifu() {
  const settings = fourShogi.defaultSettings;
  const ctx = { now: 1, random: () => 0.4 };
  const initial = fourShogi.initialState(settings, 4);
  const events = [...fourShogi.setup(initial, ctx)];
  let state = events.reduce(fourShogi.apply, initial);
  for (const action of actions as FourShogiAction[]) {
    const seat = fourShogi.pendingSeats(state)[0]!;
    const decision = fourShogi.decide(state, seat, action, ctx);
    if (!decision.ok) throw new Error(`棋譜の着手が規則に合わない: ${decision.reason}`);
    events.push(...decision.events);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  while (state.status === "playing") {
    const seat = fourShogi.pendingSeats(state)[0]!;
    const forfeited = fourShogi.forfeit(state, seat, "resigned", ctx);
    events.push(...forfeited);
    state = forfeited.reduce(fourShogi.apply, state);
  }
  return {
    gameId: fourShogi.id,
    rulesVersion: fourShogi.rulesVersion,
    seatCount: 4,
    settings,
    events,
  };
}
