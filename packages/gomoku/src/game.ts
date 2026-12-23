import { automaticEvents } from "./replay.ts";
// 五目並べを、ゲームの共通の型（docs/adr/0002-game-contract.md）に載せる。
// 規則の本文は docs/rules/gomoku.md、移し方の判断は docs/adr/0024-gomoku-port.md にある。
//
// 流れ:
// - 開始の出来事（started）で黒の席を抽選し、黒の時計を動かす。
// - 着手を受け付けると、decide が「置いた（placed）」を出来事にする。禁手 ON で次の黒に
//   打てる点がなければ、続けて「打てない（blocked）」を返す。打てる点を探すのは decide だけで、
//   apply は出来事が規則に合うかを確かめて当てはめる。

import {
  clockDeadline,
  createClock,
  defineGame,
  isTimeUp,
  passTurn,
  stopClock,
  type Clock,
  type ForfeitReason,
  type Seat,
} from "@tetraboard/game-core";
import {
  SIZE,
  cellAt,
  countStones,
  emptyBoard,
  isFull,
  isOnBoard,
  placeStone,
  winningLines,
  type Board,
  type Square,
} from "./board.ts";
import { chooseCpuAction, type CpuLevel } from "./cpu/choose.ts";
import { forbiddenReasons, type ForbiddenReason } from "./forbidden.ts";
import { defaultSettings, parseSettings, type GomokuSettings } from "./settings.ts";

export type { GomokuSettings };

const SEAT_COUNT = 2;

export type EndReason = "five" | "board_full" | "no_legal_moves" | "last_player";

export type GomokuEnd =
  | {
      readonly reason: "five";
      readonly winner: Seat;
      readonly lines: readonly (readonly Square[])[];
    }
  | { readonly reason: "board_full" }
  | { readonly reason: "no_legal_moves"; readonly loser: Seat }
  | { readonly reason: "last_player"; readonly loser: Seat; readonly forfeit: ForfeitReason };

export interface GomokuState {
  readonly board: Board;
  readonly forbiddenRules: boolean;
  readonly black: Seat | null;
  readonly turn: Seat | null;
  readonly moveCount: number;
  readonly lastMove: Square | null;
  readonly clock: Clock;
  readonly end: GomokuEnd | null;
}

export type GomokuEvent =
  | { readonly type: "started"; readonly at: number; readonly black: Seat }
  | {
      readonly type: "placed";
      readonly at: number;
      readonly seat: Seat;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "blocked"; readonly at: number; readonly seat: Seat }
  | {
      readonly type: "forfeited";
      readonly at: number;
      readonly seat: Seat;
      readonly reason: ForfeitReason;
    };

export interface GomokuAction {
  readonly type: "place";
  readonly x: number;
  readonly y: number;
}

export type ForbiddenRejection =
  | "double_three"
  | "double_four"
  | "overline"
  | "double_three_double_four"
  | "double_three_overline"
  | "double_four_overline"
  | "double_three_double_four_overline";

type PlacementRejection = "out_of_bounds" | "occupied" | ForbiddenRejection;

export type GomokuRejection =
  | "game_finished"
  | "not_started"
  | "not_your_turn"
  | "time_expired"
  | PlacementRejection;

export type GomokuView = GomokuState;

export interface GomokuOutcomeDetail {
  readonly reason: EndReason;
  readonly stones: readonly number[];
  readonly lines: readonly (readonly Square[])[];
  /** 抜けた席と理由。ADR 0118 より前に保存した記録と、旧版から変換した記録にはない。 */
  readonly eliminations?: readonly { readonly seat: Seat; readonly reason: ForfeitReason }[];
}

const REJECTION_ORDER: readonly ForbiddenReason[] = ["double_three", "double_four", "overline"];

const opponent = (seat: Seat): Seat => (seat + 1) % SEAT_COUNT;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

const usesForbiddenRules = (state: GomokuState, seat: Seat): boolean =>
  state.forbiddenRules && state.black === seat;

function placementRejection(
  state: GomokuState,
  seat: Seat,
  square: Square,
): PlacementRejection | null {
  if (!isOnBoard(square)) return "out_of_bounds";
  if (cellAt(state.board, square) !== null) return "occupied";
  if (!usesForbiddenRules(state, seat)) return null;
  const reasons = forbiddenReasons(state.board, square, seat);
  if (reasons.length === 0) return null;
  // 断る理由は、当てはまる禁手を三三、四四、長連の順につなぐ（docs/rules/gomoku.md）。
  return REJECTION_ORDER.filter((reason) => reasons.includes(reason)).join(
    "_",
  ) as ForbiddenRejection;
}

function* legalSquares(state: GomokuState, seat: Seat): Generator<Square> {
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const square = { x, y };
      if (placementRejection(state, seat, square) === null) yield square;
    }
  }
}

function hasLegalMove(state: GomokuState, seat: Seat): boolean {
  return legalSquares(state, seat).next().done === false;
}

export function legalMoves(state: GomokuState): Square[] {
  return state.turn === null || state.end !== null ? [] : [...legalSquares(state, state.turn)];
}

function invalid(event: GomokuEvent, why: string): never {
  throw new Error(`五目並べの出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function finish(state: GomokuState, end: GomokuEnd, at: number): GomokuState {
  return { ...state, turn: null, clock: stopClock(state.clock, at), end };
}

function applyPlacement(
  state: GomokuState,
  event: Extract<GomokuEvent, { type: "placed" }>,
): GomokuState {
  const { seat, x, y, at } = event;
  const lastMove = { x, y };
  const board = placeStone(state.board, seat, lastMove);
  const moved = { ...state, board, lastMove, moveCount: state.moveCount + 1 };
  const lines = winningLines(
    board,
    lastMove,
    (cell) => cell === seat,
    usesForbiddenRules(state, seat),
  );
  if (lines.length > 0) return finish(moved, { reason: "five", winner: seat, lines }, at);
  if (isFull(board)) return finish(moved, { reason: "board_full" }, at);
  const turn = opponent(seat);
  return { ...moved, turn, clock: passTurn(state.clock, turn, at) };
}

function apply(state: GomokuState, event: GomokuEvent): GomokuState {
  if (state.end !== null) invalid(event, "終局している");
  switch (event.type) {
    case "started":
      if (state.black !== null) invalid(event, "もう始まっている");
      return {
        ...state,
        board: emptyBoard(),
        black: event.black,
        turn: event.black,
        clock: passTurn(state.clock, event.black, event.at),
      };
    case "placed": {
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      const rejection = placementRejection(state, event.seat, event);
      if (rejection !== null) invalid(event, rejection);
      return applyPlacement(state, event);
    }
    case "blocked":
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      if (!usesForbiddenRules(state, event.seat)) invalid(event, "禁手の対象ではない");
      if (hasLegalMove(state, event.seat)) invalid(event, "打てる手がある");
      return finish(state, { reason: "no_legal_moves", loser: event.seat }, event.at);
    case "forfeited":
      return finish(
        state,
        { reason: "last_player", loser: event.seat, forfeit: event.reason },
        event.at,
      );
  }
}

export const gomoku = defineGame<
  {
    settings: GomokuSettings;
    state: GomokuState;
    action: GomokuAction;
    event: GomokuEvent;
    rejection: GomokuRejection;
    view: GomokuView;
    outcomeDetail: GomokuOutcomeDetail;
    cpuLevel: CpuLevel;
  },
  "gomoku"
>({
  id: "gomoku",
  rulesVersion: 1,
  automaticEvents,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "none",
  cpu: { levels: [1, 2, 3], choose: chooseCpuAction },
  defaultSettings,
  parseSettings,
  parseAction: (input) => {
    if (!isObject(input) || input["type"] !== "place") return null;
    const { x, y } = input;
    if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
    return { type: "place", x: x as number, y: y as number };
  },

  initialState: (settings, seatCount) => ({
    board: emptyBoard(),
    forbiddenRules: settings.forbiddenRules,
    black: null,
    turn: null,
    moveCount: 0,
    lastMove: null,
    clock: createClock(settings.timeControl, seatCount),
    end: null,
  }),
  setup: (_state, ctx) => [{ type: "started", at: ctx.now, black: ctx.random() < 0.5 ? 0 : 1 }],
  apply,

  turnOrder: (state) => (state.black === null ? null : state.black === 0 ? [1, 2] : [2, 1]),
  pendingSeats: (state) => (state.turn === null ? [] : [state.turn]),
  decide: (state, seat, action, ctx) => {
    if (state.end !== null) return { ok: false, reason: "game_finished" };
    if (state.black === null) return { ok: false, reason: "not_started" };
    if (state.turn !== seat) return { ok: false, reason: "not_your_turn" };
    if (isTimeUp(state.clock, ctx.now)) return { ok: false, reason: "time_expired" };
    const rejection = placementRejection(state, seat, action);
    if (rejection !== null) return { ok: false, reason: rejection };

    const placed = { type: "placed", at: ctx.now, seat, x: action.x, y: action.y } as const;
    const next = applyPlacement(state, placed);
    const events: GomokuEvent[] = [placed];
    if (
      next.turn !== null &&
      usesForbiddenRules(next, next.turn) &&
      !hasLegalMove(next, next.turn)
    ) {
      events.push({ type: "blocked", at: ctx.now, seat: next.turn });
    }
    return { ok: true, events };
  },
  forfeit: (state, seat, reason, ctx) => {
    if (state.end !== null || state.turn === null) return [];
    if (reason === "resigned" && state.turn !== seat) return [];
    return [{ type: "forfeited", at: ctx.now, seat, reason }];
  },
  nextDeadline: (state) => (state.end === null ? clockDeadline(state.clock) : null),
  onDeadline: (state, ctx) =>
    state.end === null && state.turn !== null && isTimeUp(state.clock, ctx.now)
      ? [{ type: "forfeited", at: ctx.now, seat: state.turn, reason: "timeout" }]
      : [],
  outcome: (state) => {
    const end = state.end;
    if (end === null) return null;
    const loser =
      end.reason === "five" ? opponent(end.winner) : end.reason === "board_full" ? null : end.loser;
    return {
      placements: [0, 1].map((seat) => ({ seat, rank: seat === loser ? 2 : 1 })),
      detail: {
        reason: end.reason,
        stones: countStones(state.board, SEAT_COUNT),
        lines: end.reason === "five" ? end.lines : [],
        eliminations:
          end.reason === "last_player" ? [{ seat: end.loser, reason: end.forfeit }] : [],
      },
    };
  },
  view: (state) => state,
});
