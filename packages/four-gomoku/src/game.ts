// 四人五目並べを、ゲームの共通の型（docs/adr/0002-game-contract.md）に載せる。
// 規則の本文は docs/rules/four-gomoku.md、移し方の判断は docs/adr/0025-four-gomoku-port.md にある。
//
// - 開始時に色を抽選し、出来事（started）に記録する。
// - 着手を受け付けると、decide は placed を 1 つ返す。
// - apply は出来事を当てはめ、完成、残り 1 人、満盤を判定する。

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
import { SIZE, winningLines, type Board, type Cell, type Square } from "@tetraboard/gomoku";

export const colors = ["black", "white", "red", "blue"] as const;
const seats = [0, 1, 2, 3] as const;
const SEAT_COUNT = seats.length;
export const teamForColor = { black: 0, white: 1, red: 0, blue: 1 } as const;

export type Color = (typeof colors)[number];
export type EndReason = "ranked" | "last_player" | "board_full" | "five" | "team_eliminated";
export type StandingReason = "five" | "last_player" | "board_full" | ForfeitReason;

export interface Standing {
  readonly seat: Seat;
  readonly rank: number;
  readonly reason: StandingReason;
}

export interface FourGomokuSettings {
  readonly mode: "singles" | "doubles";
  readonly timeControl: TimeControl;
}

export interface FourGomokuState {
  readonly mode: FourGomokuSettings["mode"];
  readonly board: Board;
  readonly colors: readonly Color[] | null;
  readonly turn: Seat | null;
  readonly moveCount: number;
  readonly lastMove: Square | null;
  readonly lastMoves: readonly (Square | null)[];
  readonly standings: readonly Standing[];
  readonly eliminated: readonly { seat: Seat; reason: ForfeitReason }[];
  readonly lines: readonly (readonly Square[])[];
  readonly clock: Clock;
  readonly end: { readonly reason: EndReason } | null;
}

export type FourGomokuEvent =
  | Readonly<{ type: "started"; at: number; colors: readonly Color[] }>
  | Readonly<{ type: "placed"; at: number; seat: Seat; x: number; y: number }>
  | Readonly<{ type: "forfeited"; at: number; seat: Seat; reason: ForfeitReason }>;

export interface FourGomokuAction extends Square {
  readonly type: "place";
}

export type FourGomokuRejection =
  | "game_finished"
  | "not_started"
  | "not_your_turn"
  | "time_expired"
  | "out_of_bounds"
  | "occupied";

export type FourGomokuView = FourGomokuState;

export interface FourGomokuOutcomeDetail {
  readonly mode: FourGomokuSettings["mode"];
  readonly reason: EndReason;
  /**
   * 席ごとの、順位が決まった理由（席の順）。順位そのものは placements だけに置く（ADR 0011）。
   * ダブルスは脱落した席だけに理由を入れ、ほかの席は null。
   */
  readonly seatReasons: readonly (StandingReason | null)[];
  readonly lines: FourGomokuState["lines"];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const isSeat = (seat: Seat): boolean => Number.isInteger(seat) && seat >= 0 && seat < SEAT_COUNT;

const emptyBoard = (): Board => Array<Cell>(SIZE * SIZE).fill(null);

const isOnBoard = ({ x, y }: Square): boolean =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && x < SIZE && y >= 0 && y < SIZE;

const cellAt = (board: Board, { x, y }: Square): Cell => board[y * SIZE + x] ?? null;

const isFull = (board: Board): boolean => board.every((cell) => cell !== null);

const placeStone = (board: Board, seat: Seat, { x, y }: Square): Board =>
  board.with(y * SIZE + x, seat);

export function legalMoves(state: FourGomokuState): readonly Square[] {
  if (state.colors === null || state.end !== null) return [];
  return state.board.flatMap((cell, index) =>
    cell === null ? [{ x: index % SIZE, y: Math.floor(index / SIZE) }] : [],
  );
}

export function activeSeats(state: FourGomokuState): readonly Seat[] {
  return seats.filter(
    (seat) =>
      !state.standings.some((entry) => entry.seat === seat) &&
      !state.eliminated.some((entry) => entry.seat === seat),
  );
}

function remainingRanks(state: FourGomokuState): number[] {
  return seats
    .map((seat) => seat + 1)
    .filter((rank) => !state.standings.some((entry) => entry.rank === rank));
}

function advance(
  state: FourGomokuState,
  assigned: readonly Color[],
  current: Seat,
  active: readonly Seat[],
  at: number,
): FourGomokuState {
  const start = colors.indexOf(assigned[current]!);
  for (let step = 1; step <= SEAT_COUNT; step++) {
    const turn = assigned.indexOf(colors[(start + step) % SEAT_COUNT]!);
    if (active.includes(turn)) return { ...state, turn, clock: passTurn(state.clock, turn, at) };
  }
  throw new Error("継続中の席がありません");
}

function invalid(event: FourGomokuEvent, why: string): never {
  throw new Error(`四人五目並べの出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function finish(state: FourGomokuState, reason: EndReason, at: number): FourGomokuState {
  return { ...state, turn: null, clock: stopClock(state.clock, at), end: { reason } };
}

function addStandings(state: FourGomokuState, newStandings: readonly Standing[]): FourGomokuState {
  return { ...state, standings: [...state.standings, ...newStandings] };
}

function lastPlayer(
  state: FourGomokuState,
  seat: Seat,
  reason: "ranked" | "last_player",
  at: number,
): FourGomokuState {
  const rank = remainingRanks(state)[0]!;
  return finish(addStandings(state, [{ seat, rank, reason: "last_player" }]), reason, at);
}

function placeError(board: Board, square: Square): "out_of_bounds" | "occupied" | null {
  if (!isOnBoard(square)) return "out_of_bounds";
  return cellAt(board, square) === null ? null : "occupied";
}

function apply(state: FourGomokuState, event: FourGomokuEvent): FourGomokuState {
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
      turn: black,
      clock: passTurn(state.clock, black, event.at),
    };
  }

  const assigned = state.colors;
  if (assigned === null) invalid(event, "まだ始まっていない");
  if (state.end !== null) invalid(event, "終局している");
  if (!isSeat(event.seat)) invalid(event, "席が不正");
  const { seat, at } = event;
  switch (event.type) {
    case "placed": {
      if (state.turn !== seat) invalid(event, "手番ではない");
      const error = placeError(state.board, event);
      if (error !== null) invalid(event, error);
      const square = { x: event.x, y: event.y };
      const board = placeStone(state.board, seat, square);
      const team = teamForColor[assigned[seat]!];
      const owns =
        state.mode === "singles"
          ? (cell: Cell) => cell === seat
          : (cell: Cell) => cell !== null && teamForColor[assigned[cell]!] === team;
      const lines = winningLines(board, square, owns, false);
      let moved: FourGomokuState = {
        ...state,
        board,
        moveCount: state.moveCount + 1,
        lastMove: square,
        lastMoves: state.lastMoves.with(seat, square),
        lines: [...state.lines, ...lines],
      };
      if (lines.length > 0) {
        if (state.mode === "doubles") return finish(moved, "five", at);
        const rank = remainingRanks(state)[0]!;
        moved = { ...moved, standings: [...state.standings, { seat, rank, reason: "five" }] };
      }
      const remaining = activeSeats(moved);
      if (remaining.length === 1) return lastPlayer(moved, remaining[0]!, "ranked", at);
      if (isFull(board)) {
        if (state.mode === "doubles") return finish(moved, "board_full", at);
        const rank = remainingRanks(moved)[0]!;
        const standings = remaining.map((remainingSeat) => ({
          seat: remainingSeat,
          rank,
          reason: "board_full" as const,
        }));
        return finish(addStandings(moved, standings), "board_full", at);
      }
      return advance(moved, assigned, seat, remaining, at);
    }
    case "forfeited": {
      if (!activeSeats(state).includes(seat)) invalid(event, "すでに抜けている");
      if (event.reason === "resigned" && state.turn !== seat) invalid(event, "手番ではない");
      const { reason } = event;
      if (
        reason !== "resigned" &&
        reason !== "left" &&
        reason !== "timeout" &&
        reason !== "disconnected"
      )
        invalid(event, "脱落の理由が不正");
      const dropped = {
        ...state,
        eliminated: [...state.eliminated, { seat, reason }],
      };
      if (state.mode === "doubles") return finish(dropped, "team_eliminated", at);
      const rank = remainingRanks(state).at(-1)!;
      const ranked = addStandings(dropped, [{ seat, rank, reason }]);
      const remaining = activeSeats(ranked);
      if (remaining.length === 1) return lastPlayer(ranked, remaining[0]!, "last_player", at);
      if (state.turn !== seat) return ranked;
      return advance(ranked, assigned, seat, remaining, at);
    }
    default:
      return invalid(event, "種類が不正");
  }
}

function placements(
  state: FourGomokuState,
  assigned: readonly Color[],
  reason: EndReason,
): Placement[] {
  if (state.mode === "singles") {
    return seats.map((seat) => ({
      seat,
      rank: state.standings.find((standing) => standing.seat === seat)!.rank,
    }));
  }
  const teams = assigned.map((color) => teamForColor[color]);
  let losingTeam: number | undefined;
  if (reason === "team_eliminated") losingTeam = teams[state.eliminated[0]!.seat];
  if (reason === "five") {
    const winner = cellAt(state.board, state.lastMove!)!;
    losingTeam = 1 - teams[winner]!;
  }
  return teams.map((team, seat) => ({ seat, team, rank: team === losingTeam ? 2 : 1 }));
}

export const fourGomoku = defineGame<
  {
    settings: FourGomokuSettings;
    state: FourGomokuState;
    action: FourGomokuAction;
    event: FourGomokuEvent;
    rejection: FourGomokuRejection;
    view: FourGomokuView;
    outcomeDetail: FourGomokuOutcomeDetail;
    cpuLevel: never;
  },
  "four-gomoku"
>({
  id: "four-gomoku",
  rulesVersion: 1,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "none",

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
    lastMoves: seats.map(() => null),
    standings: [],
    lines: [],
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
    const error = placeError(state.board, action);
    if (error !== null) return { ok: false, reason: error };
    return { ok: true, events: [{ type: "placed", at: ctx.now, seat, x: action.x, y: action.y }] };
  },
  forfeit: (state, seat, reason, ctx) => {
    if (state.end !== null || state.colors === null || !activeSeats(state).includes(seat))
      return [];
    if (reason === "resigned" && state.turn !== seat) return [];
    return [{ type: "forfeited", at: ctx.now, seat, reason }];
  },
  nextDeadline: (state) => clockDeadline(state.clock),
  onDeadline: (state, ctx): readonly FourGomokuEvent[] =>
    state.turn !== null && isTimeUp(state.clock, ctx.now)
      ? fourGomoku.forfeit(state, state.turn, "timeout", ctx)
      : [],
  outcome: (state) => {
    if (state.end === null || state.colors === null) return null;
    const { reason } = state.end;
    return {
      placements: placements(state, state.colors, reason),
      detail: {
        mode: state.mode,
        reason,
        seatReasons: seats.map(
          (seat) =>
            state.standings.find((entry) => entry.seat === seat)?.reason ??
            state.eliminated.find((entry) => entry.seat === seat)?.reason ??
            null,
        ),
        lines: state.lines,
      },
    };
  },
  view: (state) => state,
});
