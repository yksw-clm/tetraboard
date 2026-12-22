import {
  replay,
  type GameDefinition,
  type GameRecord,
  type GameTypes,
} from "../../../packages/game-core/src/index.ts";
import { shogi, type ShogiEvent, type ShogiSettings } from "../../../packages/shogi/src/index.ts";
import { fourShogi } from "../../../packages/four-shogi/src/index.ts";
import mate from "../../../packages/shogi/test/fixtures/cpu-1.json";
import declaration from "../../../packages/shogi/test/fixtures/declaration.json";
import repetition from "../../../packages/shogi/test/fixtures/repetition.json";

type ShogiKifuEvent =
  | ShogiEvent
  | import("../../../packages/four-shogi/src/index.ts").FourShogiEvent;
type SavedState = {
  status: string;
  turn: string | null;
  board: unknown;
  hands: unknown;
  moveNumber: number;
  result: unknown;
};

export function legacyShogi<
  T extends GameTypes & { state: SavedState; event: ShogiKifuEvent; settings: ShogiSettings },
>(definition: GameDefinition<T>, kifu: GameRecord<T>) {
  const [start, ...events] = kifu.events;
  if (start?.type !== "started") throw new Error("作り物の対局に開始がない");
  const assigned: readonly string[] = start.sides;
  const actions = events.flatMap((event): Record<string, unknown>[] => {
    if (event.type === "legacyEnded" || event.type === "started") return [];
    const side = assigned[event.seat];
    switch (event.type) {
      case "played": {
        const { action } = event;
        return [
          {
            type: "action",
            side,
            action:
              action.type === "move"
                ? { ...action, type: "movePiece" }
                : { type: "dropPiece", pieceKind: action.piece, to: action.to },
          },
        ];
      }
      case "declared":
        return [{ type: "declaration", side }];
      case "drawProposal":
        return [{ type: "drawProposal", side, proposed: event.proposed }];
      case "forfeited":
        return [{ type: "eliminate", side, reason: event.reason }];
    }
  });
  const state = replay(definition, kifu);
  const { board, hands, moveNumber, turn, status, result } = state;
  const { mainMs, byoyomiMs } = kifu.settings.timeControl;
  const rules =
    "mode" in kifu.settings && "threePlayerAttackProhibited" in kifu.settings
      ? {
          mode: kifu.settings.mode as "singles" | "doubles",
          threePlayerAttackProhibited: kifu.settings.threePlayerAttackProhibited,
        }
      : {};
  return {
    assigned,
    actions,
    rules,
    game: { rulesVersion: 1, ...rules, board, hands, moveNumber, turn, status, result },
    settings: { game: definition.id, ...rules, timeControl: { mainTimeMs: mainMs, byoyomiMs } },
  };
}

export function* synthShogi(now: number, random: () => number) {
  // 短い投了局は種から作る。詰み・宣言・千日手の手順は規則のテストと共有する。
  const ctx = { now, random };
  const settings = shogi.defaultSettings;
  let state = shogi.initialState(settings, 2);
  const events = [...shogi.setup(state, ctx)];
  state = events.reduce(shogi.apply, state);
  for (let i = 0; i < 12 && state.turn !== null; i++) {
    const seat = shogi.pendingSeats(state)[0]!;
    const legal = shogi.view(state, { kind: "spectator" }).legalActions;
    const decision = shogi.decide(state, seat, legal[Math.floor(random() * legal.length)]!, ctx);
    if (!decision.ok) throw new Error("作り物の将棋の着手が規則に合わない");
    events.push(...decision.events);
    state = decision.events.reduce(shogi.apply, state);
  }
  if (state.turn !== null)
    events.push(...shogi.forfeit(state, shogi.pendingSeats(state)[0]!, "resigned", ctx));
  yield {
    key: "resigned",
    ...legacyShogi(shogi, {
      gameId: shogi.id,
      rulesVersion: 1,
      seatCount: 2,
      settings,
      events,
    }),
  };
  for (const [key, { record }] of Object.entries({ mate, declaration, repetition })) {
    yield { key, ...legacyShogi(shogi, { ...record, events: record.events as ShogiEvent[] }) };
  }

  for (const key of ["singles", "no-humans"] as const) {
    const fourSettings = {
      ...fourShogi.defaultSettings,
      timeControl: { mainMs: 0, byoyomiMs: 30_000 },
    };
    let fourState = fourShogi.initialState(fourSettings, 4);
    const fourEvents = [...fourShogi.setup(fourState, ctx)];
    fourState = fourEvents.reduce(fourShogi.apply, fourState);
    for (let i = 0; i < 8 && fourState.turn !== null; i++) {
      const seat = fourShogi.pendingSeats(fourState)[0]!;
      const legal = fourShogi.view(fourState, { kind: "spectator" }).legalActions;
      const decision = fourShogi.decide(
        fourState,
        seat,
        legal[Math.floor(random() * legal.length)]!,
        ctx,
      );
      if (!decision.ok) throw new Error("作り物の四人将棋の着手が規則に合わない");
      fourEvents.push(...decision.events);
      fourState = decision.events.reduce(fourShogi.apply, fourState);
    }
    const eliminated = key === "no-humans" ? [0, 1] : [0, 1, 2];
    for (const seat of eliminated) {
      const generated = fourShogi.forfeit(fourState, seat, "left", ctx);
      fourEvents.push(...generated);
      fourState = generated.reduce(fourShogi.apply, fourState);
    }
    if (key === "no-humans") fourEvents.push({ type: "legacyEnded", at: now, reason: "no_humans" });
    yield {
      key,
      ...legacyShogi(fourShogi, {
        gameId: fourShogi.id,
        rulesVersion: 1,
        seatCount: 4,
        settings: fourSettings,
        events: fourEvents,
      }),
    };
  }
}
