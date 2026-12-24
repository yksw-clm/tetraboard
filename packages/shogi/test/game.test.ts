import { replay, seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import {
  shogi as game,
  type PlayAction,
  type ShogiAction,
  type ShogiEvent,
  type ShogiState,
} from "../src/index.ts";
import { entering, position } from "./fixtures.ts";
import cpu1 from "./fixtures/cpu-1.json";
import cpu4 from "./fixtures/cpu-4.json";
import declaration from "./fixtures/declaration.json";
import repetition from "./fixtures/repetition.json";

const settings = game.defaultSettings;
const ctx = (now: number, random = () => 0.75) => ({ now, random });
const spectator = { kind: "spectator" } as const;
const propose = { type: "draw", proposed: true } as const;
const cancel = { type: "draw", proposed: false } as const;
const declare = { type: "declare" } as const;
const move: PlayAction = { type: "move", from: { x: 2, y: 6 }, to: { x: 2, y: 5 }, promote: false };
const drop: PlayAction = { type: "drop", piece: "silver", to: { x: 2, y: 4 } };
const initial = () => game.initialState(settings, 2);

function start(engineState = initial()) {
  const [started] = game.setup(engineState, ctx(10));
  assert(started?.type === "started");
  return game.apply(engineState, started);
}

function decide(state: ShogiState, seat: number, action: ShogiAction, at = 20) {
  const decision = game.decide(state, seat, action, ctx(at));
  assert(decision.ok);
  const [event] = decision.events;
  assert(event !== undefined);
  return event;
}

function withPosition(engineState: ReturnType<typeof position>) {
  return start({ ...initial(), ...engineState });
}

test("開始時に先後を抽選し、南にだけ時計を渡す", () => {
  const state = initial();
  expect(game.id).toBe("shogi");
  expect(game.seats).toEqual({ min: 2, max: 2 });
  expect(game.rating).toBe("elo");
  expect(game.rulesVersion).toBe(1);
  expect(game.pendingSeats(state)).toEqual([]);
  expect(game.nextDeadline(state)).toBeNull();
  expect(game.onDeadline(state, ctx(10))).toEqual([]);
  expect(game.forfeit(state, 0, "left", ctx(10))).toEqual([]);
  expect(game.outcome(state)).toBeNull();
  expect(Object.values(state.repetitions)).toEqual([
    { count: 1, nonChecks: { south: 0, north: 0 } },
  ]);
  expect(game.decide(state, 0, propose, ctx(10))).toEqual({ ok: false, reason: "not_started" });
  for (const [random, assigned, seat] of [
    [0, ["north", "south"], 1],
    [0.75, ["south", "north"], 0],
  ] as const) {
    const events = game.setup(
      state,
      ctx(10, () => random),
    );
    expect(events).toEqual([{ type: "started", at: 10, sides: assigned }]);
    const started = events.reduce(game.apply, state);
    expect(game.pendingSeats(started)).toEqual([seat]);
    expect(started.clock.running).toEqual({ seat, since: 10 });
    expect(game.nextDeadline(started)).toBe(330010);
  }
});

test("時計の設定と全種類の操作の形を確かめる", () => {
  expect(settings).toEqual({ timeControl: { mainMs: 300000, byoyomiMs: 30000 } });
  expect(game.parseSettings({ ...settings, extra: true })).toEqual(settings);
  for (const bad of [
    null,
    {},
    { timeControl: { mainMs: 0, byoyomiMs: 0 } },
    { timeControl: { mainMs: -1, byoyomiMs: 30 } },
  ])
    expect(game.parseSettings(bad)).toBeNull();
  for (const action of [move, drop, propose, cancel, declare])
    expect(game.parseAction(action)).toEqual(action);
  for (const piece of ["rook", "bishop", "gold", "silver", "knight", "lance", "pawn"])
    expect(game.parseAction({ ...drop, piece })).toEqual({ ...drop, piece });
  for (const bad of [
    null,
    { type: "action" },
    { ...drop, piece: "king" },
    { ...move, promote: 1 },
    { ...move, from: { x: 0.5, y: 1 } },
    { ...propose, proposed: "true" },
  ])
    expect(game.parseAction(bad)).toBeNull();
  const normalized = game.parseAction({ ...drop, to: { x: -0, y: 1 } });
  expect(normalized).toEqual({ ...drop, to: { x: 0, y: 1 } });
});

test("着手と駒打ちを記録し、手番外や不正な着手を拒否する", () => {
  const started = start();
  const before = structuredClone(started);
  const event = decide(started, 0, move);
  expect(event).toEqual({ type: "played", at: 20, seat: 0, action: move, end: null });
  const moved = game.apply(started, event);
  expect(started).toEqual(before);
  expect(game.pendingSeats(moved)).toEqual([1]);
  expect(moved.clock.running).toEqual({ seat: 1, since: 20 });
  expect(moved.clock.remainingMs).toEqual([299990, 300000]);
  expect(game.view(moved, spectator).lastMove).toEqual({ ...moved.lastMove, action: move });
  expect(game.decide(started, 1, move, ctx(20))).toEqual({ ok: false, reason: "not_your_turn" });
  const outside = game.parseAction({ ...move, to: { x: -1, y: 0 } });
  assert(outside !== null);
  expect(game.decide(started, 0, outside, ctx(20))).toEqual({ ok: false, reason: "out_of_bounds" });
  expect(game.decide(started, 0, drop, ctx(20))).toEqual({
    ok: false,
    reason: "missing_hand_piece",
  });
  const held = {
    ...started,
    hands: { ...started.hands, south: { ...started.hands.south, silver: 1 } },
  };
  expect(game.decide(held, 1, drop, ctx(20))).toEqual({ ok: false, reason: "not_your_turn" });
  const dropped = game.apply(held, decide(held, 0, drop));
  expect(dropped.hands.south.silver).toBe(0);
  expect(game.view(dropped, spectator).lastMove).toEqual({ ...dropped.lastMove, action: drop });
});

test("手番外でも持将棋を提案・取消でき、裁定まで時計を進めない", () => {
  const state = withPosition(entering(10, 24));
  const event = decide(state, 1, propose);
  expect(event).toEqual({ type: "drawProposal", seat: 1, at: 20, proposed: true, end: null });
  const first = game.apply(state, event);
  expect(first.turn).toBe("south");
  expect(first.moveNumber).toBe(0);
  expect(first.repetitions).toBe(state.repetitions);
  expect(first.clock).toBe(state.clock);
  expect(game.apply(first, decide(first, 1, propose, 21))).toEqual(first);
  const cancelled = game.apply(first, decide(first, 1, cancel, 22));
  expect(cancelled.drawProposals).toEqual([]);
  expect(cancelled.clock).toBe(state.clock);
  expect(game.apply(cancelled, decide(cancelled, 1, cancel, 23))).toEqual(cancelled);
  const agreed = decide(first, 0, propose, 24);
  expect(agreed).toEqual({
    type: "drawProposal",
    seat: 0,
    at: 24,
    proposed: true,
    end: { winner: null, reason: "impasse" },
  });
  expect(() => game.apply(first, { ...agreed, end: null } as ShogiEvent)).toThrow(
    "終局の結果が一致しない",
  );
  const finished = game.apply(first, agreed);
  expect(finished.clock.running).toBeNull();
  expect(finished.clock.remainingMs).toEqual([299986, 300000]);
  expect(game.outcome(finished)).toEqual({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason: "impasse" },
  });
  expect(game.decide(start(), 1, propose, ctx(20))).toEqual({
    ok: false,
    reason: "impasse_unavailable",
  });
});

test.each([
  [23, 1, "invalid_declaration"],
  [24, null, "declaration"],
  [30, null, "declaration"],
  [31, 0, "declaration"],
] as const)("入玉宣言（%i点）の裁定を記録し時計を止める", (points, winner, reason) => {
  const state = withPosition(entering(10, points));
  expect(game.decide(state, 1, declare, ctx(20))).toEqual({ ok: false, reason: "not_your_turn" });
  const event = decide(state, 0, declare);
  assert(event.type === "declared");
  expect(event.end).toEqual({ winner, reason });
  expect(() => game.apply(state, { ...event, end: { winner, reason: "repetition" } })).toThrow(
    "終局の結果が一致しない",
  );
  const finished = game.apply(state, event);
  expect(finished.result).toEqual({
    winner: winner === null ? null : state.sides?.[winner],
    reason,
  });
  expect(finished.clock.running).toBeNull();
  expect(finished.clock.remainingMs).toEqual([299990, 300000]);
  expect(game.pendingSeats(finished)).toEqual([]);
  expect(game.decide(finished, 0, declare, ctx(20))).toEqual({
    ok: false,
    reason: "game_finished",
  });
});

test.each(["resigned", "left", "timeout", "disconnected"] as const)(
  "投了と外部脱落（%s）は本人の負けになる",
  (reason) => {
    const state = start();
    const seat = reason === "resigned" ? 0 : 1;
    expect(game.forfeit(state, 1, "resigned", ctx(20))).toEqual([]);
    const [event] = game.forfeit(state, seat, reason, ctx(20));
    assert(event?.type === "forfeited");
    expect(event).toEqual({ type: "forfeited", at: 20, seat, reason });
    const finished = game.apply(state, event);
    expect(finished.board).toBe(state.board);
    expect(finished.clock.running).toBeNull();
    expect(game.nextDeadline(finished)).toBeNull();
    expect(game.forfeit(finished, 1 - seat, reason, ctx(21))).toEqual([]);
    expect(game.outcome(finished)).toEqual({
      placements: [
        { seat: 0, rank: seat === 0 ? 2 : 1 },
        { seat: 1, rank: seat === 1 ? 2 : 1 },
      ],
      detail: { reason },
    });
  },
);

test("期限ちょうどで手番外の操作も断り、時間切れで終局する", () => {
  const state = start();
  const deadline = game.nextDeadline(state);
  assert(deadline !== null);
  for (const seat of [0, 1])
    for (const action of [move, drop, declare, propose, cancel])
      expect(game.decide(state, seat, action, ctx(deadline))).toEqual({
        ok: false,
        reason: "time_expired",
      });
  expect(game.onDeadline(state, ctx(deadline - 1))).toEqual([]);
  const events = game.onDeadline(state, ctx(deadline));
  expect(events).toEqual([{ type: "forfeited", seat: 0, reason: "timeout", at: deadline }]);
  const finished = events.reduce(game.apply, state);
  expect(finished.clock.running).toBeNull();
  expect(finished.clock.remainingMs).toEqual([0, 300000]);
  expect(game.onDeadline(finished, ctx(deadline + 1))).toEqual([]);
  expect(game.decide(finished, 1, cancel, ctx(deadline + 1))).toEqual({
    ok: false,
    reason: "game_finished",
  });
});

test("着手による終局で次の席に時計を渡さない", () => {
  const state = withPosition({ ...position(), moveNumber: 499 });
  const action = {
    type: "move",
    from: { x: 4, y: 8 },
    to: { x: 5, y: 8 },
    promote: false,
  } as const;
  const event = decide(state, 0, action);
  expect(event).toEqual({
    type: "played",
    seat: 0,
    at: 20,
    action,
    end: { winner: null, reason: "move_limit" },
  });
  const finished = game.apply(state, event);
  expect(finished.clock.running).toBeNull();
  expect(finished.clock.remainingMs).toEqual([299990, 300000]);
  expect(game.view(finished, spectator)).toMatchObject({ legalActions: [], declaration: null });
});

test("王手なしで合法手がなくなった側を負けにする", () => {
  const fixture = position([
    [0, 0, { id: 2, side: "north", kind: "king", promoted: false }],
    [0, 3, { id: 3, side: "south", kind: "gold", promoted: false }],
    [2, 1, { id: 4, side: "south", kind: "gold", promoted: false }],
  ]);
  const board = fixture.board.map((row) => [...row]);
  board[0]![4] = null;
  const state = withPosition({ ...fixture, board });
  const action = {
    type: "move",
    from: { x: 0, y: 3 },
    to: { x: 0, y: 2 },
    promote: false,
  } as const;
  const event = decide(state, 0, action);
  assert(event.type === "played");
  expect(event.end).toEqual({ winner: 0, reason: "no_legal_actions" });
  expect(() =>
    game.apply(state, { ...event, end: { winner: 1, reason: "no_legal_actions" } }),
  ).toThrow("終局の結果が一致しない");
  const finished = game.apply(state, event);
  expect(game.view(finished, spectator).checks.north).toBe(false);
  expect(finished.clock.running).toBeNull();
});

test("公開状態は全員共通で、千日手の数え表を含めない", () => {
  expect(game.view(initial(), spectator)).toMatchObject({ legalActions: [], declaration: null });
  const state = start();
  const view = game.view(state, spectator);
  expect(view).not.toHaveProperty("repetitions");
  expect(view.repetitionActions).toEqual([]);
  expect(view.legalActions).toHaveLength(30);
  expect(view.checks).toEqual({ south: false, north: false });
  expect(view.impasseAvailable).toBe(false);
  expect(view.declaration).toMatchObject({ eligible: false });
  expect(game.view(state, { kind: "seat", seat: 0 })).toEqual(view);
  expect(game.view(state, { kind: "seat", seat: 1 })).toEqual(view);
  expect(game.view(withPosition(entering()), spectator)).toMatchObject({
    impasseAvailable: true,
    declaration: { eligible: true, outcome: "win" },
  });
  const checked = withPosition(
    position([[4, 4, { id: 3, kind: "rook", side: "north", promoted: false }]]),
  );
  expect(game.view(checked, spectator).checks).toEqual({ south: true, north: false });
});

test("壊れた出来事の終局結果・手番・操作・配席・二重の開始を拒否する", () => {
  const state = start();
  const event = decide(state, 0, move);
  assert(event.type === "played");
  expect(() => game.apply(state, { ...event, end: { reason: "checkmate", winner: 0 } })).toThrow(
    "終局の結果が一致しない",
  );
  expect(() => game.apply(state, { ...event, seat: 1 })).toThrow("not_your_turn");
  expect(() => game.apply(state, { ...event, action: { ...move, to: { x: -1, y: 0 } } })).toThrow(
    "out_of_bounds",
  );
  expect(() => game.apply(state, { ...event, at: Infinity })).toThrow("時刻が不正");
  const started = { type: "started", at: 10, sides: ["south", "north"] } as const;
  expect(() => game.apply(state, started)).toThrow("もう始まっている");
  expect(() => game.apply(initial(), { ...started, sides: ["south", "south"] })).toThrow(
    "方向の割り当てが不正",
  );
  expect(() => game.apply(initial(), event)).toThrow("まだ始まっていない");
  expect(() => game.apply(game.apply(state, decide(state, 0, declare)), event)).toThrow(
    "game_finished",
  );
});

const fixtures = { "cpu-1": cpu1, "cpu-4": cpu4, declaration, repetition };

for (const [name, { record, expected }] of Object.entries(fixtures)) {
  test(`旧版の棋譜を再生すると盤・持ち駒・結果・手数が一致する（${name}）`, () => {
    const { board, hands, result, moveNumber } = replay(game, {
      ...record,
      gameId: game.id,
      events: record.events as ShogiEvent[],
    });
    expect({ board, hands, result, moveNumber }).toEqual(expected);
  });
}

test.each(Array.from({ length: 20 }, (_, index) => index + 1))(
  "乱数種 %i の対局を JSON の棋譜から再現する",
  (seed) => {
    const random = seededRandom(seed);
    const context = (now: number) => ctx(now, random);
    const events: ShogiEvent[] = [];
    let state = initial();
    function append(newEvents: readonly ShogiEvent[]) {
      events.push(...newEvents);
      state = newEvents.reduce(game.apply, state);
    }
    if (seed % 5 === 0) {
      // 旧棋譜の序盤から入玉まで進め、提案できる局面から乱数で指す。
      const prefix = declaration.record.events as ShogiEvent[];
      append(
        prefix.slice(
          0,
          prefix.findIndex((event) => event.type === "drawProposal"),
        ),
      );
    } else {
      append(game.setup(state, context(0)));
    }
    for (let step = 0; step < 60 && state.status === "playing"; step++) {
      const [seat] = game.pendingSeats(state);
      assert(seat !== undefined);
      const view = game.view(state, spectator);
      if (view.impasseAvailable && (step === 0 || random() < 0.25)) {
        append([decide(state, 1 - seat, propose, events.length)]);
        if (step === 0 || random() < 0.5) append([decide(state, 1 - seat, cancel, events.length)]);
      }
      if (step === 59) {
        const reason = seed % 2 === 0 ? "resigned" : "left";
        append(
          game.forfeit(
            state,
            reason === "resigned" ? seat : 1 - seat,
            reason,
            context(events.length),
          ),
        );
        break;
      }
      const actions = view.legalActions;
      const action = actions[Math.floor(random() * actions.length)];
      assert(action !== undefined);
      append([decide(state, seat, action, events.length)]);
    }
    const restored: ShogiEvent[] = JSON.parse(JSON.stringify(events));
    expect(restored).toEqual(events);
    expect(
      replay(game, { gameId: game.id, rulesVersion: 1, settings, seatCount: 2, events: restored }),
    ).toEqual(state);
  },
);

test("開始時に席ごとの手番を記録する", () => {
  const before = game.initialState(game.defaultSettings, 2);
  expect(game.turnOrder?.(before)).toBeNull();
  const setup = game.setup(before, { now: 10, random: () => 0.75 });
  const state = setup.reduce(game.apply, before);
  const [seat] = game.pendingSeats(state);
  const order = game.turnOrder?.(state);
  expect(order?.[seat!]).toBe(1);
  expect(order?.toSorted()).toEqual([1, 2]);
});
