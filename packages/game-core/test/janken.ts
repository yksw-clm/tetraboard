// 契約を確かめるための小さなゲーム（じゃんけん）。本番では使わない。
// 盤のゲームにはない「同時に操作する」「相手の手を隠す」「時間で進む」を含めている。

import { defineGame, type ForfeitReason, type Placement, type Seat } from "../src/index.ts";

export type Hand = "rock" | "paper" | "scissors";

const HANDS: readonly Hand[] = ["rock", "paper", "scissors"];
const BEATS: Record<Hand, Hand> = { rock: "scissors", paper: "rock", scissors: "paper" };

/** 手を出すまでの持ち時間。 */
export const TIME_LIMIT_MS = 10_000;

interface State {
  readonly deadline: number | null;
  readonly hands: readonly (Hand | null)[];
  readonly forfeited: readonly (ForfeitReason | null)[];
}

type Event =
  | { readonly type: "started"; readonly at: number }
  | { readonly type: "chosen"; readonly seat: Seat; readonly hand: Hand }
  | { readonly type: "forfeited"; readonly seat: Seat; readonly reason: ForfeitReason };

type View = {
  readonly deadline: number | null;
  /** 席ごとに、出した手。まだ見せられない手は "hidden"、出していなければ null。 */
  readonly hands: readonly (Hand | "hidden" | null)[];
};

const isHand = (value: unknown): value is Hand => HANDS.includes(value as Hand);

const isDone = (state: State) =>
  state.hands.every((hand, seat) => hand !== null || state.forfeited[seat] !== null);

const pendingSeats = (state: State): Seat[] =>
  state.deadline === null
    ? []
    : state.hands.flatMap((hand, seat) =>
        hand === null && state.forfeited[seat] === null ? [seat] : [],
      );

export const janken = defineGame<
  {
    settings: Record<string, never>;
    state: State;
    action: { readonly hand: Hand };
    event: Event;
    rejection: "not_pending";
    view: View;
    outcomeDetail: "decided" | "draw";
    cpuLevel: 1;
  },
  "janken"
>({
  id: "janken",
  rulesVersion: 1,
  seats: { min: 2, max: 2 },
  rating: "none",
  defaultSettings: {},

  parseSettings: (input) =>
    typeof input === "object" && input !== null && Object.keys(input).length === 0 ? {} : null,
  parseAction: (input) =>
    typeof input === "object" && input !== null && "hand" in input && isHand(input.hand)
      ? { hand: input.hand }
      : null,

  initialState: (_settings, seatCount) => ({
    deadline: null,
    hands: Array.from({ length: seatCount }, () => null),
    forfeited: Array.from({ length: seatCount }, () => null),
  }),
  setup: (_state, ctx) => [{ type: "started", at: ctx.now }],
  apply: (state, event) => {
    switch (event.type) {
      case "started":
        return { ...state, deadline: event.at + TIME_LIMIT_MS };
      case "chosen":
        return { ...state, hands: state.hands.with(event.seat, event.hand) };
      case "forfeited":
        return { ...state, forfeited: state.forfeited.with(event.seat, event.reason) };
    }
  },

  pendingSeats,
  decide: (state, seat, action) =>
    pendingSeats(state).includes(seat)
      ? { ok: true, events: [{ type: "chosen", seat, hand: action.hand }] }
      : { ok: false, reason: "not_pending" },
  forfeit: (state, seat, reason) =>
    state.forfeited[seat] === null && !isDone(state) ? [{ type: "forfeited", seat, reason }] : [],
  nextDeadline: (state) => (isDone(state) ? null : state.deadline),
  onDeadline: (state) =>
    pendingSeats(state).map((seat) => ({ type: "forfeited", seat, reason: "timeout" })),
  outcome: (state) => {
    if (state.deadline === null || !isDone(state)) return null;
    const [a, b] = state.hands;
    const winner = a && b ? (BEATS[a] === b ? 0 : BEATS[b] === a ? 1 : null) : a ? 0 : b ? 1 : null;
    const placements: Placement[] = [0, 1].map((seat) => ({
      seat,
      rank: winner === null || winner === seat ? 1 : 2,
    }));
    return { placements, detail: winner === null ? "draw" : "decided" };
  },

  view: (state, viewer) => {
    const revealed = isDone(state);
    return {
      deadline: state.deadline,
      hands: state.hands.map((hand, seat) =>
        hand === null || revealed || (viewer.kind === "seat" && viewer.seat === seat)
          ? hand
          : "hidden",
      ),
    };
  },

  cpu: {
    levels: [1],
    choose: (_view, _seat, _level, random) => ({ hand: HANDS[Math.floor(random() * 3)] ?? "rock" }),
  },
});
