// 四人将棋の方向を席の番号に読み替え、確定処理と時計を出来事に結びつける。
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
  type Seat,
  type TimeControl,
} from "@tetraboard/game-core";
import {
  applyAction,
  createInitialState,
  eliminateSide,
  getActionAvailability,
  setDrawProposal,
} from "./engine/game.ts";
import {
  handPieceKinds,
  sides,
  teamForSide,
  type Elimination,
  type FourShogiAction as EngineAction,
  type FourShogiState as EngineState,
  type GameMode,
  type GameResult,
  type HandPieceKind,
  type MoveError,
  type MoveRecord,
  type Position,
  type Side,
} from "./engine/types.ts";

const SEAT_COUNT = 4;

export interface FourShogiSettings {
  readonly mode: GameMode;
  readonly threePlayerAttackProhibited: boolean;
  readonly timeControl: TimeControl;
}

export type FourShogiState = EngineState & {
  readonly sides: readonly Side[] | null;
  readonly clock: Clock;
};

type PlayAction =
  | Readonly<{ type: "move"; from: Position; to: Position; promote: boolean }>
  | Readonly<{ type: "drop"; piece: HandPieceKind; to: Position }>;

export type FourShogiAction = PlayAction | Readonly<{ type: "draw"; proposed: boolean }>;

type AutomaticElimination = Readonly<{
  seat: Seat;
  reason: "checkmate" | "no_legal_actions";
}>;

export type FourShogiEvent =
  | Readonly<{ type: "started"; at: number; sides: readonly Side[] }>
  | Readonly<{
      type: "played";
      at: number;
      seat: Seat;
      action: PlayAction;
      eliminated: readonly AutomaticElimination[];
    }>
  | Readonly<{ type: "drawProposal"; at: number; seat: Seat; proposed: boolean }>
  | Readonly<{
      type: "forfeited";
      at: number;
      seat: Seat;
      reason: ForfeitReason;
      eliminated: readonly AutomaticElimination[];
    }>;

export type FourShogiRejection = MoveError | "invalid_proposal" | "not_started" | "time_expired";

type PublicState<T> = T extends FourShogiState ? Omit<T, "repetitions" | "lastMove"> : never;
export type FourShogiView = PublicState<FourShogiState> & {
  readonly lastMove: (Omit<MoveRecord, "action"> & { readonly action: PlayAction }) | null;
  readonly legalActions: readonly PlayAction[];
  readonly forbiddenActions: readonly PlayAction[];
};

export interface FourShogiOutcomeDetail {
  readonly mode: GameMode;
  readonly reason: GameResult["reason"];
  readonly eliminations: readonly Readonly<Omit<Elimination, "side"> & { seat: Seat }>[];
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
  return { x, y };
}

function parseAction(input: unknown): FourShogiAction | null {
  if (!isObject(input)) return null;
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

function toEngine(action: PlayAction): EngineAction {
  return action.type === "move"
    ? { type: "movePiece", from: action.from, to: action.to, promote: action.promote }
    : { type: "dropPiece", pieceKind: action.piece, to: action.to };
}

function fromEngine(action: EngineAction): PlayAction {
  return action.type === "movePiece"
    ? { type: "move", from: action.from, to: action.to, promote: action.promote }
    : { type: "drop", piece: action.pieceKind, to: action.to };
}

function automaticEliminations(
  assigned: readonly Side[],
  eliminations: readonly Elimination[],
): AutomaticElimination[] {
  const automatic: AutomaticElimination[] = [];
  for (const { side, reason } of eliminations) {
    if (reason === "checkmate" || reason === "no_legal_actions")
      automatic.push({ seat: assigned.indexOf(side), reason });
  }
  return automatic;
}

function invalid(event: FourShogiEvent, why: string): never {
  throw new Error(`四人将棋の出来事が規則に合いません（${why}）: ${JSON.stringify(event)}`);
}

function apply(state: FourShogiState, event: FourShogiEvent): FourShogiState {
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
  const side = assigned?.[event.seat];
  if (assigned === null) invalid(event, "まだ始まっていない");
  if (!Number.isInteger(event.seat) || side === undefined) invalid(event, "席が不正");

  let next: EngineState;
  switch (event.type) {
    case "played":
    case "forfeited": {
      let result;
      if (event.type === "played") {
        const action = parseAction(event.action);
        if (action === null || action.type === "draw") invalid(event, "操作が不正");
        result = applyAction(state, side, toEngine(action));
      } else {
        result = eliminateSide(state, side, event.reason);
      }
      if (!result.ok) invalid(event, result.reason);
      const expected = automaticEliminations(assigned, result.eliminations);
      if (
        !Array.isArray(event.eliminated) ||
        expected.length !== event.eliminated.length ||
        !expected.every(
          ({ seat, reason }, i) =>
            event.eliminated[i]?.seat === seat && event.eliminated[i]?.reason === reason,
        )
      )
        invalid(event, "自動で起きた脱落が一致しない");
      next = result.state;
      break;
    }
    case "drawProposal": {
      const result = setDrawProposal(state, side, event.proposed);
      if (!result.ok) invalid(event, result.reason);
      next = result.state;
      break;
    }
    default:
      return invalid(event, "種類が不正");
  }

  let clock = state.clock;
  if (next.turn === null) clock = stopClock(clock, event.at);
  else if (state.turn !== next.turn) clock = passTurn(clock, assigned.indexOf(next.turn), event.at);
  return { ...next, sides: assigned, clock };
}

function pendingSeats(state: FourShogiState): readonly Seat[] {
  return state.sides === null || state.turn === null ? [] : [state.sides.indexOf(state.turn)];
}

export const fourShogi = defineGame<
  {
    settings: FourShogiSettings;
    state: FourShogiState;
    action: FourShogiAction;
    event: FourShogiEvent;
    rejection: FourShogiRejection;
    view: FourShogiView;
    outcomeDetail: FourShogiOutcomeDetail;
    cpuLevel: never;
  },
  "four-shogi"
>({
  id: "four-shogi",
  rulesVersion: 1,
  seats: { min: SEAT_COUNT, max: SEAT_COUNT },
  rating: "skill",
  defaultSettings: {
    mode: "singles",
    threePlayerAttackProhibited: true,
    timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
  },

  parseSettings: (input) => {
    if (!isObject(input)) return null;
    const { mode, threePlayerAttackProhibited } = input;
    if (
      (mode !== "singles" && mode !== "doubles") ||
      typeof threePlayerAttackProhibited !== "boolean"
    )
      return null;
    const timeControl = parseTimeControl(input.timeControl);
    return timeControl === null ? null : { mode, threePlayerAttackProhibited, timeControl };
  },
  parseAction,

  initialState: (settings, seatCount) => ({
    ...createInitialState(settings),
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

  pendingSeats,
  decide: (state, seat, action, ctx) => {
    if (state.status === "finished") return { ok: false, reason: "game_finished" };
    if (state.sides === null) return { ok: false, reason: "not_started" };
    if (state.sides[seat] !== state.turn) return { ok: false, reason: "not_your_turn" };
    if (isTimeUp(state.clock, ctx.now)) return { ok: false, reason: "time_expired" };

    if (action.type === "draw") {
      const result = setDrawProposal(state, state.turn, action.proposed);
      if (!result.ok) return result;
      return {
        ok: true,
        events: [{ type: "drawProposal", at: ctx.now, seat, proposed: action.proposed }],
      };
    }
    const result = applyAction(state, state.turn, toEngine(action));
    if (!result.ok) return result;
    const eliminated = automaticEliminations(state.sides, result.eliminations);
    return { ok: true, events: [{ type: "played", at: ctx.now, seat, action, eliminated }] };
  },
  forfeit: (state, seat, reason, ctx) => {
    const side = state.sides?.[seat];
    if (state.sides === null || side === undefined) return [];
    const result = eliminateSide(state, side, reason);
    if (!result.ok) return [];
    const eliminated = automaticEliminations(state.sides, result.eliminations);
    return [{ type: "forfeited", at: ctx.now, seat, reason, eliminated }];
  },
  nextDeadline: (state) => clockDeadline(state.clock),
  onDeadline: (state, ctx): readonly FourShogiEvent[] => {
    const [seat] = pendingSeats(state);
    return seat !== undefined && isTimeUp(state.clock, ctx.now)
      ? fourShogi.forfeit(state, seat, "timeout", ctx)
      : [];
  },
  outcome: (state) => {
    const { result, sides: assigned } = state;
    if (result === null || assigned === null) return null;
    return {
      placements: assigned.map((side, seat) => {
        if (result.mode === "singles")
          return { seat, rank: result.standings.find((entry) => entry.side === side)!.rank };
        const team = teamForSide(side);
        return {
          seat,
          team: team === "south-north" ? 0 : 1,
          rank: result.winner === null || result.winner === team ? 1 : 2,
        };
      }),
      detail: {
        reason: result.reason,
        mode: result.mode,
        eliminations: state.eliminations.map(({ side, ...entry }) => ({
          ...entry,
          seat: assigned.indexOf(side),
        })),
      },
    };
  },
  view: (state) => {
    const { repetitions: _repetitions, lastMove, ...rest } = state;
    const publicState = {
      ...rest,
      lastMove: lastMove === null ? null : { ...lastMove, action: fromEngine(lastMove.action) },
    };
    if (state.sides === null) return { ...publicState, legalActions: [], forbiddenActions: [] };
    const { legalActions, threePlayerAttackForbiddenActions } = getActionAvailability(state);
    return {
      ...publicState,
      legalActions: legalActions.map(fromEngine),
      forbiddenActions: threePlayerAttackForbiddenActions.map(fromEngine),
    };
  },
});
