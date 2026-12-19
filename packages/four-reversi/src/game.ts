// 四人リバーシを、ゲームの共通の型に載せる。規則の本文は docs/rules/four-reversi.md にある。
import {
  clockDeadline,
  createClock,
  defineGame,
  isTimeUp,
  parseTimeControl,
  passTurn,
  stopClock,
  type Clock,
  type ForfeitReason,
  type Placement,
  type Seat,
  type TimeControl,
} from "@tetraboard/game-core";
import {
  countStones,
  emptyBoard,
  initialBoard,
  isFull,
  legalMoves,
  placeStone,
  type Board,
  type PlaceError,
  type Square,
} from "./board.ts";

const colors = ["black", "white", "red", "blue"] as const;
const seats = [0, 1, 2, 3] as const;
const SEAT_COUNT = seats.length;
const teamForColor = { black: 0, white: 1, red: 0, blue: 1 } as const;

export type Color = (typeof colors)[number];

export interface FourReversiSettings {
  readonly mode: "singles" | "doubles";
  readonly timeControl: TimeControl;
}

export type EndReason = "board_full" | "all_passed" | "last_player" | "team_eliminated";
export type FourReversiEnd = Readonly<{ reason: EndReason }>;
export type FourReversiElimination = Readonly<{ seat: Seat; reason: ForfeitReason }>;

export interface FourReversiState {
  readonly mode: FourReversiSettings["mode"];
  readonly board: Board;
  /** 席ごとの色。開始前は null。 */
  readonly colors: readonly Color[] | null;
  readonly turn: Seat | null;
  readonly moveCount: number;
  readonly lastMove: Square | null;
  /** 続けて自動パスした席。着手と脱落で数え直す。 */
  readonly passed: readonly Seat[];
  readonly eliminated: readonly FourReversiElimination[];
  readonly clock: Clock;
  readonly end: FourReversiEnd | null;
}

export type FourReversiEvent =
  | Readonly<{ type: "started"; at: number; colors: readonly Color[] }>
  | Readonly<{ type: "placed"; at: number; seat: Seat; x: number; y: number }>
  | Readonly<{ type: "passed"; at: number; seat: Seat }>
  | Readonly<{ type: "forfeited"; at: number; seat: Seat; reason: ForfeitReason }>;

export interface FourReversiAction extends Square {
  readonly type: "place";
}

export type FourReversiRejection =
  | "game_finished"
  | "not_started"
  | "not_your_turn"
  | "time_expired"
  | PlaceError;

export interface FourReversiView extends FourReversiState {
  readonly legalMoves: readonly Square[];
}

export interface FourReversiOutcomeDetail {
  readonly mode: FourReversiSettings["mode"];
  readonly reason: EndReason;
  readonly stones: readonly (number | null)[];
  readonly eliminations: readonly FourReversiElimination[];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isSeat = (seat: Seat): boolean => Number.isInteger(seat) && seat >= 0 && seat < SEAT_COUNT;

const activeSeats = (state: FourReversiState): readonly Seat[] =>
  seats.filter((seat) => !state.eliminated.some((entry) => entry.seat === seat));

function nextSeat(assigned: readonly Color[], current: Seat, active: readonly Seat[]): Seat {
  const order = colors.map((color) => assigned.indexOf(color));
  const start = order.indexOf(current);
  for (let step = 1; step <= SEAT_COUNT; step++) {
    const seat = order[(start + step) % SEAT_COUNT]!;
    if (active.includes(seat)) return seat;
  }
  throw new Error("継続中の席がありません");
}

function invalid(event: FourReversiEvent, why: string): never {
  throw new Error(`四人リバーシの出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function finish(state: FourReversiState, reason: EndReason, at: number): FourReversiState {
  return { ...state, turn: null, clock: stopClock(state.clock, at), end: { reason } };
}

function advance(
  state: FourReversiState,
  assigned: readonly Color[],
  current: Seat,
  active: readonly Seat[],
  at: number,
): FourReversiState {
  const turn = nextSeat(assigned, current, active);
  return { ...state, turn, clock: passTurn(state.clock, turn, at) };
}

function apply(state: FourReversiState, event: FourReversiEvent): FourReversiState {
  if (!Number.isFinite(event.at)) invalid(event, "時刻が不正");
  if (event.type === "started") {
    if (state.colors !== null) invalid(event, "もう始まっている");
    const assigned = event.colors;
    if (
      !Array.isArray(assigned) ||
      assigned.length !== SEAT_COUNT ||
      !colors.every((color) => assigned.includes(color))
    )
      invalid(event, "色の割り当てが不正");
    const black = assigned.indexOf("black");
    return {
      ...state,
      colors: [...assigned],
      board: initialBoard(
        black,
        assigned.indexOf("white"),
        assigned.indexOf("red"),
        assigned.indexOf("blue"),
      ),
      turn: black,
      clock: passTurn(state.clock, black, event.at),
    };
  }

  const assigned = state.colors;
  if (assigned === null) invalid(event, "まだ始まっていない");
  if (state.end !== null) invalid(event, "終局している");
  if (!isSeat(event.seat)) invalid(event, "席が不正");
  const active = activeSeats(state);
  switch (event.type) {
    case "placed": {
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      const placed = placeStone(state.board, event.seat, event, active);
      if (!placed.ok) invalid(event, placed.reason);
      const moved = {
        ...state,
        board: placed.board,
        moveCount: state.moveCount + 1,
        lastMove: { x: event.x, y: event.y },
        passed: [],
      };
      if (isFull(placed.board)) return finish(moved, "board_full", event.at);
      return advance(moved, assigned, event.seat, active, event.at);
    }
    case "passed": {
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      if (legalMoves(state.board, event.seat, active).length > 0) invalid(event, "打てる手がある");
      const passed = { ...state, passed: [...state.passed, event.seat] };
      if (passed.passed.length >= active.length) return finish(passed, "all_passed", event.at);
      return advance(passed, assigned, event.seat, active, event.at);
    }
    case "forfeited": {
      if (!active.includes(event.seat)) invalid(event, "すでに抜けている");
      if (event.reason === "resigned" && state.turn !== event.seat) invalid(event, "手番ではない");
      if (
        event.reason !== "resigned" &&
        event.reason !== "left" &&
        event.reason !== "timeout" &&
        event.reason !== "disconnected"
      ) {
        invalid(event, "脱落の理由が不正");
      }
      const dropped = {
        ...state,
        eliminated: [...state.eliminated, { seat: event.seat, reason: event.reason }],
        passed: [],
      };
      if (state.mode === "doubles") return finish(dropped, "team_eliminated", event.at);
      const remaining = activeSeats(dropped);
      if (remaining.length === 1) return finish(dropped, "last_player", event.at);
      if (state.turn !== event.seat) return dropped;
      return advance(dropped, assigned, event.seat, remaining, event.at);
    }
    default:
      return invalid(event, "種類が不正");
  }
}

/** 自動パスは原因になった出来事と同じ時刻で記録する。 */
function withPasses(state: FourReversiState, first: FourReversiEvent): readonly FourReversiEvent[] {
  const events = [first];
  let next = apply(state, first);
  while (next.turn !== null && legalMoves(next.board, next.turn, activeSeats(next)).length === 0) {
    const pass: FourReversiEvent = { type: "passed", at: first.at, seat: next.turn };
    events.push(pass);
    next = apply(next, pass);
  }
  return events;
}

function placements(
  state: FourReversiState,
  assigned: readonly Color[],
  stones: readonly (number | null)[],
): Placement[] {
  if (state.mode === "singles") {
    return seats.map((seat) => {
      const count = stones[seat]!;
      const rank =
        count === null
          ? SEAT_COUNT - state.eliminated.findIndex((entry) => entry.seat === seat)
          : 1 + stones.filter((other) => other !== null && other > count).length;
      return { seat, rank };
    });
  }

  const teams = assigned.map((color) => teamForColor[color]);
  const totals = [0, 0];
  for (const [seat, team] of teams.entries()) totals[team] = totals[team]! + (stones[seat] ?? 0);
  const loser = state.eliminated[0];
  return teams.map((team, seat) => {
    const lost =
      loser === undefined ? totals[team]! < totals[1 - team]! : teams[loser.seat] === team;
    return { seat, team, rank: lost ? 2 : 1 };
  });
}

export const fourReversi = defineGame<
  {
    settings: FourReversiSettings;
    state: FourReversiState;
    action: FourReversiAction;
    event: FourReversiEvent;
    rejection: FourReversiRejection;
    view: FourReversiView;
    outcomeDetail: FourReversiOutcomeDetail;
    cpuLevel: never;
  },
  "four-reversi"
>({
  id: "four-reversi",
  rulesVersion: 1,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "skill",
  defaultSettings: {
    mode: "singles",
    timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
  },

  parseSettings: (input) => {
    if (!isObject(input)) return null;
    const { mode } = input;
    if (mode !== "singles" && mode !== "doubles") return null;
    const timeControl = parseTimeControl(input.timeControl);
    return timeControl === null ? null : { mode, timeControl };
  },
  parseAction: (input) => {
    if (!isObject(input) || input.type !== "place") return null;
    const { x, y } = input;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    return { type: "place", x: x as number, y: y as number };
  },

  initialState: (settings, seatCount) => ({
    mode: settings.mode,
    board: emptyBoard(),
    colors: null,
    turn: null,
    moveCount: 0,
    lastMove: null,
    passed: [],
    eliminated: [],
    clock: createClock(settings.timeControl, seatCount),
    end: null,
  }),
  setup: (_state, ctx) => {
    const assigned: Color[] = [...colors];
    for (let i = assigned.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.random() * (i + 1));
      [assigned[i], assigned[j]] = [assigned[j]!, assigned[i]!];
    }
    return [{ type: "started", at: ctx.now, colors: assigned }];
  },
  apply,

  pendingSeats: (state) => (state.turn === null ? [] : [state.turn]),
  decide: (state, seat, action, ctx) => {
    if (state.end !== null) return { ok: false, reason: "game_finished" };
    if (state.colors === null) return { ok: false, reason: "not_started" };
    if (state.turn !== seat) return { ok: false, reason: "not_your_turn" };
    if (isTimeUp(state.clock, ctx.now)) return { ok: false, reason: "time_expired" };
    const placed = placeStone(state.board, seat, action, activeSeats(state));
    if (!placed.ok) return placed;
    return {
      ok: true,
      events: withPasses(state, { type: "placed", at: ctx.now, seat, x: action.x, y: action.y }),
    };
  },
  forfeit: (state, seat, reason, ctx) => {
    if (state.end !== null || state.colors === null || !activeSeats(state).includes(seat))
      return [];
    if (reason === "resigned" && state.turn !== seat) return [];
    return withPasses(state, { type: "forfeited", at: ctx.now, seat, reason });
  },
  nextDeadline: (state) => clockDeadline(state.clock),
  onDeadline: (state, ctx): readonly FourReversiEvent[] =>
    state.turn !== null && isTimeUp(state.clock, ctx.now)
      ? fourReversi.forfeit(state, state.turn, "timeout", ctx)
      : [],
  outcome: (state) => {
    if (state.end === null || state.colors === null) return null;
    const stones = countStones(state.board).map((count, seat) =>
      state.eliminated.some((entry) => entry.seat === seat) ? null : count,
    );
    return {
      placements: placements(state, state.colors, stones),
      detail: {
        mode: state.mode,
        reason: state.end.reason,
        stones,
        eliminations: state.eliminated,
      },
    };
  },

  view: (state) => ({
    ...state,
    legalMoves: state.turn === null ? [] : legalMoves(state.board, state.turn, activeSeats(state)),
  }),
});
