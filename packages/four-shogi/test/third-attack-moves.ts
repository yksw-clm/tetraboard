import { fourShogi, type FourShogiAction } from "../src/index.ts";

// 最後の銀打ちは、すでに 2 人が攻めている相手への新しい攻撃。
const moves = [
  [3, 8, 2, 7],
  [0, 2, 1, 1],
  [2, 0, 1, 1],
  [8, 6, 7, 7],
  [6, 8, 7, 7],
  [1, 5, 2, 5],
  ["silver", 2, 2],
  [8, 5, 8, 6],
  [7, 7, 8, 6],
  [1, 3, 2, 3],
  [2, 2, 2, 3],
  [8, 2, 7, 1],
  [8, 6, 7, 5],
  [8, 4, 7, 5],
  ["gold", 5, 5],
  [1, 4, 1, 1],
  [2, 3, 2, 4],
  ["silver", 7, 0],
  ["silver", 2, 1],
] as const;

export const thirdAttackMoves = moves.map(([x, y, toX, toY]): FourShogiAction =>
  typeof x === "string"
    ? { type: "drop", piece: x, to: { x: y, y: toX } }
    : { type: "move", from: { x, y }, to: { x: toX, y: toY }, promote: false },
);

export function thirdAttackKifu() {
  const settings = { ...fourShogi.defaultSettings, threePlayerAttackProhibited: false };
  const ctx = { now: 100, random: () => 0 };
  const initial = fourShogi.initialState(settings, 4);
  const events = [...fourShogi.setup(initial, ctx)];
  let state = events.reduce(fourShogi.apply, initial);
  for (const action of thirdAttackMoves) {
    const decision = fourShogi.decide(state, fourShogi.pendingSeats(state)[0]!, action, ctx);
    if (!decision.ok) throw new Error(decision.reason);
    events.push(...decision.events);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  while (state.status === "playing") {
    const forfeited = fourShogi.forfeit(state, fourShogi.pendingSeats(state)[0]!, "resigned", ctx);
    events.push(...forfeited);
    state = forfeited.reduce(fourShogi.apply, state);
  }
  return { settings, events, state };
}
