// 将棋の方向を席の番号に読み替え、裁定と時計を出来事に結びつける。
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
import { fromEngine, toEngine, type PlayAction } from "./action.ts";
import {
  canProposeImpasse,
  declarationStatus,
  declareEnteringKing,
  setDrawProposal,
} from "./engine/adjudication.ts";
import { getCheckState } from "./engine/board.ts";
import { applyAction, createInitialState, eliminateSide, getLegalActions } from "./engine/game.ts";
import {
  handPieceKinds,
  sides,
  type GameResult,
  type MoveError,
  type MoveRecord,
  type Position,
  type ShogiAction as EngineAction,
  type ShogiState as EngineState,
  type Side,
} from "./engine/types.ts";

import { defaultSettings, parseSettings, type ShogiSettings } from "./settings.ts";

const SEAT_COUNT = 2;

export type ShogiState = EngineState & {
  readonly sides: readonly Side[] | null;
  readonly clock: Clock;
};

export type ShogiAction =
  | PlayAction
  | Readonly<{ type: "draw"; proposed: boolean }>
  | Readonly<{ type: "declare" }>;
type ShogiEnd = Readonly<{ reason: GameResult["reason"]; winner: Seat | null }>;
export type ShogiEvent =
  | Readonly<{ type: "started"; at: number; sides: readonly Side[] }>
  | Readonly<{ type: "played"; at: number; seat: Seat; action: PlayAction; end: ShogiEnd | null }>
  | Readonly<{
      type: "drawProposal";
      at: number;
      seat: Seat;
      proposed: boolean;
      end: ShogiEnd | null;
    }>
  | Readonly<{ type: "declared"; at: number; seat: Seat; end: ShogiEnd }>
  | Readonly<{ type: "forfeited"; at: number; seat: Seat; reason: ForfeitReason }>;

export type ShogiRejection = MoveError | "not_started" | "time_expired";
type PublicState<T> = T extends ShogiState ? Omit<T, "repetitions" | "lastMove"> : never;
export type ShogiView = PublicState<ShogiState> & {
  readonly lastMove: (Omit<MoveRecord, "action"> & { readonly action: PlayAction }) | null;
  readonly legalActions: readonly PlayAction[];
  readonly checks: Readonly<Record<Side, boolean>>;
  readonly impasseAvailable: boolean;
  readonly declaration: ReturnType<typeof declarationStatus> | null;
  /** 指すと同じ局面が 4 回目になって対局が終わる手と、手番の側から見た結果。 */
  readonly repetitionActions: readonly RepetitionAction[];
};

export type RepetitionAction = {
  readonly action: PlayAction;
  readonly outcome: "win" | "draw" | "loss";
};

// 3 回出た局面がなければ、どの手も 4 回目にならないので、手を試さない。
function repetitionActions(state: EngineState, legal: readonly EngineAction[]): RepetitionAction[] {
  const side = state.turn;
  if (side === null || !Object.values(state.repetitions).some(({ count }) => count >= 3)) return [];
  return legal.flatMap((action) => {
    const result = applyAction(state, side, action);
    const ended = result.ok ? result.state.result : null;
    if (ended?.reason !== "repetition" && ended?.reason !== "perpetual_check") return [];
    const outcome = ended.winner === null ? "draw" : ended.winner === side ? "win" : "loss";
    return [{ action: fromEngine(action), outcome }];
  });
}

export interface ShogiOutcomeDetail {
  readonly reason: GameResult["reason"];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

function parsePosition(input: unknown): Position | null {
  if (!isObject(input)) return null;
  const { x, y } = input;
  if (
    typeof x !== "number" ||
    typeof y !== "number" ||
    !Number.isInteger(x) ||
    !Number.isInteger(y)
  )
    return null;
  return { x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

function parseAction(input: unknown): ShogiAction | null {
  if (!isObject(input)) return null;
  if (input.type === "declare") return { type: "declare" };
  if (input.type === "draw" && typeof input.proposed === "boolean")
    return { type: "draw", proposed: input.proposed };
  const to = parsePosition(input.to);
  if (to === null) return null;
  if (input.type === "move" && typeof input.promote === "boolean") {
    const from = parsePosition(input.from);
    if (from !== null) return { type: "move", from, to, promote: input.promote };
  }
  if (input.type === "drop") {
    const piece = handPieceKinds.find((kind) => kind === input.piece);
    if (piece !== undefined) return { type: "drop", piece, to };
  }
  return null;
}

function toEnd(result: GameResult, assigned: readonly Side[]): ShogiEnd {
  return {
    reason: result.reason,
    winner: result.winner === null ? null : assigned.indexOf(result.winner),
  };
}

function invalid(event: ShogiEvent, why: string): never {
  throw new Error(`将棋の出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function apply(state: ShogiState, event: ShogiEvent): ShogiState {
  if (!Number.isFinite(event.at)) invalid(event, "時刻が不正");
  if (event.type === "started") {
    if (state.sides !== null) invalid(event, "もう始まっている");
    if (
      !Array.isArray(event.sides) ||
      event.sides.length !== SEAT_COUNT ||
      !sides.every((side) => event.sides.includes(side))
    )
      invalid(event, "方向の割り当てが不正");
    return {
      ...state,
      sides: [...event.sides],
      clock: passTurn(state.clock, event.sides.indexOf("south"), event.at),
    };
  }

  const assigned = state.sides;
  if (assigned === null) invalid(event, "まだ始まっていない");
  const side = assigned[event.seat];
  if (!Number.isInteger(event.seat) || side === undefined) invalid(event, "席が不正");

  let result;
  switch (event.type) {
    case "played": {
      const action = parseAction(event.action);
      if (action === null || action.type === "draw" || action.type === "declare")
        invalid(event, "操作が不正");
      result = applyAction(state, side, toEngine(action));
      break;
    }
    case "drawProposal":
      result = setDrawProposal(state, side, event.proposed);
      break;
    case "declared":
      result = declareEnteringKing(state, side);
      break;
    case "forfeited":
      if (
        event.reason !== "resigned" &&
        event.reason !== "left" &&
        event.reason !== "timeout" &&
        event.reason !== "disconnected"
      )
        invalid(event, "脱落の理由が不正");
      result = eliminateSide(state, side, event.reason);
      break;
    default:
      return invalid(event, "種類が不正");
  }
  if (!result.ok) invalid(event, result.reason);
  const next = result.state;
  if (event.type !== "forfeited") {
    const expected = next.result === null ? null : toEnd(next.result, assigned);
    if (
      expected === null
        ? event.end !== null
        : event.end?.reason !== expected.reason || event.end.winner !== expected.winner
    )
      invalid(event, "終局の結果が一致しない");
  }

  let clock = state.clock;
  if (next.turn === null) clock = stopClock(clock, event.at);
  else if (event.type === "played") clock = passTurn(clock, assigned.indexOf(next.turn), event.at);
  return { ...next, sides: assigned, clock };
}

function pendingSeats(state: ShogiState): readonly Seat[] {
  return state.sides === null || state.turn === null ? [] : [state.sides.indexOf(state.turn)];
}

export type ShogiTypes<Level = never> = {
  settings: ShogiSettings;
  state: ShogiState;
  action: ShogiAction;
  event: ShogiEvent;
  rejection: ShogiRejection;
  view: ShogiView;
  outcomeDetail: ShogiOutcomeDetail;
  cpuLevel: Level;
};

export const shogiRules = defineGame<ShogiTypes, "shogi">({
  id: "shogi",
  rulesVersion: 1,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "elo",
  defaultSettings,
  parseSettings,
  parseAction,

  initialState: (settings, seatCount) => ({
    ...createInitialState(),
    sides: null,
    clock: createClock(settings.timeControl, seatCount),
  }),
  setup: (_state, ctx) => {
    const assigned: Side[] = [...sides];
    for (let i = assigned.length - 1; i > 0; i--) {
      const j = Math.floor(ctx.random() * (i + 1));
      [assigned[i], assigned[j]] = [assigned[j]!, assigned[i]!];
    }
    return [{ type: "started", at: ctx.now, sides: assigned }];
  },
  apply,

  turnOrder: (state) => state.sides?.map((side) => (side === "south" ? 1 : 2)) ?? null,
  pendingSeats,
  decide: (state, seat, action, ctx) => {
    if (state.status === "finished") return { ok: false, reason: "game_finished" };
    const assigned = state.sides;
    if (assigned === null) return { ok: false, reason: "not_started" };
    if (isTimeUp(state.clock, ctx.now)) return { ok: false, reason: "time_expired" };

    const side = assigned[seat];
    if (side === undefined) return { ok: false, reason: "not_your_turn" };
    const at = ctx.now;
    if (action.type === "draw") {
      const result = setDrawProposal(state, side, action.proposed);
      if (!result.ok) return result;
      const end = result.state.result === null ? null : toEnd(result.state.result, assigned);
      return {
        ok: true,
        events: [{ type: "drawProposal", at, seat, proposed: action.proposed, end }],
      };
    }
    if (side !== state.turn) return { ok: false, reason: "not_your_turn" };
    if (action.type === "declare") {
      const result = declareEnteringKing(state, side);
      if (!result.ok) return result;
      return {
        ok: true,
        events: [{ type: "declared", at, seat, end: toEnd(result.state.result!, assigned) }],
      };
    }
    const result = applyAction(state, side, toEngine(action));
    if (!result.ok) return result;
    const end = result.state.result === null ? null : toEnd(result.state.result, assigned);
    return { ok: true, events: [{ type: "played", at, seat, action, end }] };
  },
  forfeit: (state, seat, reason, ctx) => {
    const side = state.sides?.[seat];
    if (side === undefined) return [];
    const result = eliminateSide(state, side, reason);
    return result.ok ? [{ type: "forfeited", at: ctx.now, seat, reason }] : [];
  },
  nextDeadline: (state) => clockDeadline(state.clock),
  onDeadline: (state, ctx): readonly ShogiEvent[] => {
    const [seat] = pendingSeats(state);
    return seat !== undefined && isTimeUp(state.clock, ctx.now)
      ? shogiRules.forfeit(state, seat, "timeout", ctx)
      : [];
  },
  outcome: (state) => {
    const { result, sides: assigned } = state;
    if (result === null || assigned === null) return null;
    return {
      placements: assigned.map((side, seat) => ({
        seat,
        rank: result.winner === null || result.winner === side ? 1 : 2,
      })),
      detail: { reason: result.reason },
    };
  },
  view: (state) => {
    const { repetitions: _repetitions, lastMove, ...rest } = state;
    const active = state.sides !== null && state.turn !== null;
    const legal = active ? getLegalActions(state) : [];
    return {
      ...rest,
      lastMove: lastMove === null ? null : { ...lastMove, action: fromEngine(lastMove.action) },
      legalActions: legal.map(fromEngine),
      repetitionActions: repetitionActions(state, legal),
      checks: getCheckState(state),
      impasseAvailable: canProposeImpasse(state),
      declaration: active ? declarationStatus(state, state.turn) : null,
    };
  },
});
