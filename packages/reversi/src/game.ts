import { automaticEvents } from "./replay.ts";
// リバーシを、ゲームの共通の型（docs/adr/0002-game-contract.md）に載せる。
// 規則の本文は docs/rules/reversi.md にある。
//
// 流れ:
// - 開始の出来事（started）で黒の席を抽選し、石を並べ、黒の時計を動かす。
// - 着手を受け付けると、decide が「置いた（placed）」と、続く自動パス（passed）を出来事にする。
//   打てない席を探すのは decide だけで、apply は出来事のとおりに当てはめる。
// - 時刻は出来事に書く。時計は、その時刻で手番を渡す。

import {
  clockDeadline,
  createClock,
  defineGame,
  isTimeUp,
  passTurn,
  stopClock,
  type Clock,
  type ForfeitReason,
  type Placement,
  type Seat,
} from "@tetraboard/game-core";
import {
  countStones,
  emptyBoard,
  findNextTurn,
  initialBoard,
  isFull,
  legalMoves,
  placeStone,
  type Board,
  type PlaceError,
  type Square,
} from "./board.ts";
import { chooseCpuAction, type CpuLevel } from "./cpu/choose.ts";
import { defaultSettings, parseSettings, type ReversiSettings } from "./settings.ts";

const SEAT_COUNT = 2;

/** 終わり方。旧版の記録と同じ名前にしている。 */
export type EndReason =
  /** 盤が埋まった。 */
  | "board_full"
  /** 2 人とも打てなくなった。空きマスが残っていても終わる。 */
  | "all_passed"
  /** 片方が抜けた（投了、退室、時間切れ、切断）。石の数に関係なく、残ったほうの勝ち。 */
  | "last_player";

export type ReversiEnd =
  | { readonly reason: "board_full" | "all_passed" }
  | { readonly reason: "last_player"; readonly loser: Seat; readonly forfeit: ForfeitReason };

export interface ReversiState {
  readonly board: Board;
  /** 黒（先手）の席。開始の前は null。 */
  readonly black: Seat | null;
  /** 打つ番の席。開始の前と終局のあとは null。 */
  readonly turn: Seat | null;
  /** 置いた石の数。自動パスは数えない。 */
  readonly moveCount: number;
  /** 最後に石を置いたマス。画面の印に使う。 */
  readonly lastMove: Square | null;
  /** 続けて自動パスした数。石を置くと 0 に戻る。 */
  readonly passes: number;
  readonly clock: Clock;
  readonly end: ReversiEnd | null;
}

export type ReversiEvent =
  | { readonly type: "started"; readonly at: number; readonly black: Seat }
  | {
      readonly type: "placed";
      readonly at: number;
      readonly seat: Seat;
      readonly x: number;
      readonly y: number;
    }
  | { readonly type: "passed"; readonly at: number; readonly seat: Seat }
  | {
      readonly type: "forfeited";
      readonly at: number;
      readonly seat: Seat;
      readonly reason: ForfeitReason;
    };

export interface ReversiAction {
  readonly type: "place";
  readonly x: number;
  readonly y: number;
}

export type ReversiRejection = "game_finished" | "not_your_turn" | "time_expired" | PlaceError;

/** 盤の状態はすべて公開なので、状態に「今打てるマス」を足しただけのもの。 */
export interface ReversiView extends ReversiState {
  readonly legalMoves: readonly Square[];
}

export interface ReversiOutcomeDetail {
  readonly reason: EndReason;
  /** 席ごとの、終局したときの石の数。 */
  readonly stones: readonly number[];
  /** 抜けた席と理由。ADR 0118 より前に保存した記録と、旧版から変換した記録にはない。 */
  readonly eliminations?: readonly { readonly seat: Seat; readonly reason: ForfeitReason }[];
}

/** 0 と 1 の席の、相手の席。 */
const opponent = (seat: Seat): Seat => (seat + 1) % SEAT_COUNT;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/** 出来事が規則に合わないとき。正しく作った棋譜なら起きない。壊れた棋譜の再生で起きる。 */
function invalid(event: ReversiEvent, why: string): never {
  throw new Error(`リバーシの出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function apply(state: ReversiState, event: ReversiEvent): ReversiState {
  switch (event.type) {
    case "started": {
      if (state.black !== null) invalid(event, "もう始まっている");
      return {
        ...state,
        board: initialBoard(event.black, opponent(event.black)),
        black: event.black,
        turn: event.black,
        clock: passTurn(state.clock, event.black, event.at),
      };
    }
    case "placed": {
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      const placed = placeStone(state.board, event.seat, event);
      if (!placed.ok) invalid(event, placed.reason);
      const moved = {
        ...state,
        board: placed.board,
        moveCount: state.moveCount + 1,
        lastMove: { x: event.x, y: event.y },
        passes: 0,
      };
      if (isFull(placed.board)) {
        return {
          ...moved,
          turn: null,
          clock: stopClock(state.clock, event.at),
          end: { reason: "board_full" },
        };
      }
      const next = opponent(event.seat);
      return { ...moved, turn: next, clock: passTurn(state.clock, next, event.at) };
    }
    case "passed": {
      if (state.turn !== event.seat) invalid(event, "手番ではない");
      if (legalMoves(state.board, event.seat).length > 0) invalid(event, "打てる手がある");
      const passes = state.passes + 1;
      if (passes === SEAT_COUNT) {
        return {
          ...state,
          passes,
          turn: null,
          clock: stopClock(state.clock, event.at),
          end: { reason: "all_passed" },
        };
      }
      const next = opponent(event.seat);
      return { ...state, passes, turn: next, clock: passTurn(state.clock, next, event.at) };
    }
    case "forfeited": {
      if (state.end !== null) invalid(event, "終局している");
      return {
        ...state,
        turn: null,
        clock: stopClock(state.clock, event.at),
        end: { reason: "last_player", loser: event.seat, forfeit: event.reason },
      };
    }
  }
}

function placements(state: ReversiState, stones: readonly number[]): Placement[] {
  const end = state.end;
  if (end?.reason === "last_player") {
    return [0, 1].map((seat) => ({ seat, rank: seat === end.loser ? 2 : 1 }));
  }
  const [first = 0, second = 0] = stones;
  return [
    { seat: 0, rank: first >= second ? 1 : 2 },
    { seat: 1, rank: second >= first ? 1 : 2 },
  ];
}

export const reversi = defineGame<
  {
    settings: ReversiSettings;
    state: ReversiState;
    action: ReversiAction;
    event: ReversiEvent;
    rejection: ReversiRejection;
    view: ReversiView;
    outcomeDetail: ReversiOutcomeDetail;
    cpuLevel: CpuLevel;
  },
  "reversi"
>({
  id: "reversi",
  rulesVersion: 1,
  automaticEvents,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "elo",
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
    black: null,
    turn: null,
    moveCount: 0,
    lastMove: null,
    passes: 0,
    clock: createClock(settings.timeControl, seatCount),
    end: null,
  }),
  setup: (_state, ctx) => [{ type: "started", at: ctx.now, black: ctx.random() < 0.5 ? 0 : 1 }],
  apply,

  turnOrder: (state) => (state.black === null ? null : state.black === 0 ? [1, 2] : [2, 1]),
  pendingSeats: (state) => (state.turn === null ? [] : [state.turn]),
  decide: (state, seat, action, ctx) => {
    if (state.end !== null) return { ok: false, reason: "game_finished" };
    if (state.turn !== seat) return { ok: false, reason: "not_your_turn" };
    if (isTimeUp(state.clock, ctx.now)) return { ok: false, reason: "time_expired" };
    const placed = placeStone(state.board, seat, action);
    if (!placed.ok) return { ok: false, reason: placed.reason };

    const { passed } = findNextTurn(placed.board, seat, SEAT_COUNT);
    return {
      ok: true,
      events: [
        { type: "placed", at: ctx.now, seat, x: action.x, y: action.y },
        ...passed.map((passer) => ({ type: "passed" as const, at: ctx.now, seat: passer })),
      ],
    };
  },
  forfeit: (state, seat, reason, ctx) => {
    if (state.end !== null || state.turn === null) return [];
    // 投了は自分の手番のときだけ。退室・時間切れ・切断はいつでも負けになる。
    if (reason === "resigned" && state.turn !== seat) return [];
    return [{ type: "forfeited", at: ctx.now, seat, reason }];
  },
  nextDeadline: (state) => (state.end === null ? clockDeadline(state.clock) : null),
  onDeadline: (state, ctx) =>
    state.end === null && state.turn !== null && isTimeUp(state.clock, ctx.now)
      ? [{ type: "forfeited", at: ctx.now, seat: state.turn, reason: "timeout" }]
      : [],
  outcome: (state) => {
    const { end } = state;
    if (end === null) return null;
    const stones = countStones(state.board, SEAT_COUNT);
    return {
      placements: placements(state, stones),
      detail: {
        reason: end.reason,
        stones,
        eliminations:
          end.reason === "last_player" ? [{ seat: end.loser, reason: end.forfeit }] : [],
      },
    };
  },

  view: (state) => ({
    ...state,
    legalMoves: state.turn === null ? [] : legalMoves(state.board, state.turn),
  }),

  cpu: {
    levels: [1, 2, 3],
    choose: chooseCpuAction,
  },
});
