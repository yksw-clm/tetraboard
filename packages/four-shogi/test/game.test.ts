import { createClock, passTurn, replay } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import {
  fourShogi as game,
  type FourShogiAction,
  type FourShogiEvent,
  type FourShogiSettings,
  type FourShogiState,
} from "../src/index.ts";
import { fixture, position } from "./helpers.ts";
import agreement from "./fixtures/agreement.json";
import lastPlayer from "./fixtures/last_player.json";
import repetition from "./fixtures/repetition.json";
import teamEliminated from "./fixtures/team_eliminated.json";

const settings = game.defaultSettings;
const ctx = (now: number) => ({ now, random: () => 0 });
const propose = { type: "draw", proposed: true } as const;
const spectator = { kind: "spectator" } as const;

function initial() {
  return game.initialState(settings, 4);
}

function start(options: FourShogiSettings = settings) {
  const state = game.initialState(options, 4);
  const [started] = game.setup(state, ctx(10));
  assert(started?.type === "started");
  return { started, state: game.apply(state, started) };
}

test("開始の抽選で席へ方向を割り当て、南の時計を動かす", () => {
  expect(game.pendingSeats(initial())).toEqual([]);
  expect(game.nextDeadline(initial())).toBeNull();
  expect(Object.values(initial().repetitions)).toEqual([1]);
  expect(game.decide(initial(), 0, propose, ctx(10))).toEqual({ ok: false, reason: "not_started" });
  const { started, state } = start();
  expect(started.sides).toEqual(["west", "north", "east", "south"]);
  expect(game.pendingSeats(state)).toEqual([3]);
  expect(state.clock.running).toEqual({ seat: 3, since: 10 });
  expect(() => game.apply(state, started)).toThrow("もう始まっている");
  expect(() =>
    game.apply(initial(), { ...started, sides: ["south", "west", "north", "north"] }),
  ).toThrow("方向の割り当てが不正");
});

test("設定と操作の形を確かめ、盤外の座標は判定まで渡す", () => {
  expect(game.parseSettings(settings)).toEqual(settings);
  expect(game.parseSettings({ ...settings, mode: "other" })).toBeNull();
  expect(game.parseSettings({ ...settings, threePlayerAttackProhibited: 1 })).toBeNull();
  expect(game.parseSettings({ ...settings, timeControl: { mainMs: 0, byoyomiMs: 0 } })).toBeNull();
  expect(game.parseAction({ type: "drop", piece: "king", to: position("A1") })).toBeNull();
  expect(game.parseAction({ type: "draw", proposed: "true" })).toBeNull();
  expect(
    game.parseAction({ type: "move", from: { x: 0.5, y: 1 }, to: position("A1"), promote: false }),
  ).toBeNull();
  const action = game.parseAction({
    type: "move",
    from: position("E7"),
    to: position("E0"),
    promote: false,
  });
  assert(action !== null);
  const { state } = start();
  expect(game.decide(state, 3, action, ctx(12))).toEqual({ ok: false, reason: "out_of_bounds" });
});

test("手番外・期限ちょうど・終局後の操作を断る", () => {
  const { state } = start({ ...settings, mode: "doubles" });
  const deadline = game.nextDeadline(state);
  assert(deadline !== null);
  expect(game.decide(state, 0, propose, ctx(deadline))).toEqual({
    ok: false,
    reason: "not_your_turn",
  });
  expect(game.decide(state, 3, propose, ctx(deadline))).toEqual({
    ok: false,
    reason: "time_expired",
  });
  expect(game.onDeadline(state, ctx(deadline - 1))).toEqual([]);
  const [event] = game.onDeadline(state, ctx(deadline));
  assert(event !== undefined);
  expect(event).toEqual({
    type: "forfeited",
    at: deadline,
    seat: 3,
    reason: "timeout",
    eliminated: [],
  });
  const finished = game.apply(state, event);
  expect(game.nextDeadline(finished)).toBeNull();
  expect(game.decide(finished, 3, propose, ctx(deadline))).toEqual({
    ok: false,
    reason: "game_finished",
  });
  expect(game.outcome(finished)?.placements).toEqual([
    { seat: 0, team: 1, rank: 1 },
    { seat: 1, team: 0, rank: 2 },
    { seat: 2, team: 1, rank: 1 },
    { seat: 3, team: 0, rank: 2 },
  ]);
});

test("手番外の退室と引分の提案では時計を動かさない", () => {
  const { state } = start();
  expect(game.forfeit(state, 0, "resigned", ctx(15))).toEqual([]);
  const [event] = game.forfeit(state, 0, "left", ctx(15));
  assert(event !== undefined);
  const left = game.apply(state, event);
  expect(left.clock).toBe(state.clock);
  expect(game.forfeit(left, 0, "timeout", ctx(16))).toEqual([]);
  const decision = game.decide(left, 3, propose, ctx(17));
  assert(decision.ok && decision.events[0]);
  const proposed = game.apply(left, decision.events[0]);
  expect(proposed.clock).toBe(left.clock);
  expect(proposed.drawProposals).toEqual(["south"]);
  expect(game.apply(proposed, decision.events[0])).toEqual(proposed);
  const cancelled = game.decide(proposed, 3, { ...propose, proposed: false }, ctx(18));
  assert(cancelled.ok && cancelled.events[0]);
  expect(game.apply(proposed, cancelled.events[0]).drawProposals).toEqual([]);
});

test("同時に詰んだ席を順に記録し、その席には時計を渡さない", () => {
  const state: FourShogiState = {
    ...fixture({
      kings: { south: "E9" },
      pieces: [
        { side: "south", kind: "rook", at: "E2" },
        { side: "south", kind: "rook", at: "B1" },
        { side: "south", kind: "rook", at: "H1" },
        { side: "south", kind: "gold", at: "B3" },
        { side: "south", kind: "gold", at: "H3" },
      ],
    }),
    sides: ["west", "north", "east", "south"],
    clock: passTurn(createClock(settings.timeControl, 4), 3, 10),
  };
  const decision = game.decide(
    state,
    3,
    {
      type: "move",
      from: position("E2"),
      to: position("E1"),
      promote: false,
    },
    ctx(15),
  );
  assert(decision.ok);
  const [played] = decision.events;
  assert(played?.type === "played");
  expect(played.eliminated).toEqual([
    { seat: 0, reason: "checkmate" },
    { seat: 1, reason: "checkmate" },
  ]);
  expect(() =>
    game.apply(state, { ...played, eliminated: played.eliminated.toReversed() }),
  ).toThrow("自動で起きた脱落が一致しない");
  const moved = game.apply(state, played);
  expect(moved.clock.running).toEqual({ seat: 2, since: 15 });
  expect(moved.clock.remainingMs).toEqual([300000, 300000, 300000, 299995]);
  const [left] = game.forfeit(moved, 2, "left", ctx(18));
  assert(left?.type === "forfeited");
  expect(left.eliminated).toEqual([]);
  expect(() =>
    game.apply(moved, { ...left, eliminated: [{ seat: 2, reason: "checkmate" }] }),
  ).toThrow("自動で起きた脱落が一致しない");
  expect(game.outcome(game.apply(moved, left))?.placements).toEqual([
    { seat: 0, rank: 3 },
    { seat: 1, rank: 3 },
    { seat: 2, rank: 2 },
    { seat: 3, rank: 1 },
  ]);
});

test("退室後に確定した詰みを、退室した本人と区別して記録する", () => {
  const { state: started } = start();
  const state: FourShogiState = {
    ...fixture({
      kings: { south: "E9" },
      pieces: [
        { side: "south", kind: "rook", at: "E1" },
        { side: "south", kind: "rook", at: "B1" },
        { side: "south", kind: "rook", at: "H1" },
        { side: "south", kind: "gold", at: "B3" },
        { side: "south", kind: "gold", at: "H3" },
      ],
    }),
    sides: started.sides,
    clock: started.clock,
  };
  const [event] = game.forfeit(state, 2, "left", ctx(15));
  assert(event?.type === "forfeited");
  expect(event.eliminated).toEqual([
    { seat: 0, reason: "checkmate" },
    { seat: 1, reason: "checkmate" },
  ]);
  expect(() => game.apply(state, { ...event, eliminated: [] })).toThrow(
    "自動で起きた脱落が一致しない",
  );
  expect(game.apply(state, event).clock.running).toBeNull();
});

test("ダブルスの引分では両チームを1位にする", () => {
  let { state } = start({ ...settings, mode: "doubles" });
  for (let count = 0; count < 4; count++) {
    const [seat] = game.pendingSeats(state);
    assert(seat !== undefined);
    const proposal = game.decide(state, seat, propose, ctx(20 + count * 2));
    assert(proposal.ok && proposal.events[0]);
    state = game.apply(state, proposal.events[0]);
    if (count === 3) break;
    const [action] = game.view(state, spectator).legalActions;
    assert(action !== undefined);
    const play = game.decide(state, seat, action, ctx(21 + count * 2));
    assert(play.ok && play.events[0]);
    state = game.apply(state, play.events[0]);
  }
  expect(game.outcome(state)).toEqual({
    placements: [
      { seat: 0, team: 1, rank: 1 },
      { seat: 1, team: 0, rank: 1 },
      { seat: 2, team: 1, rank: 1 },
      { seat: 3, team: 0, rank: 1 },
    ],
    detail: { mode: "doubles", reason: "agreement", eliminations: [] },
  });
  expect(state.clock.running).toBeNull();
});

test.each([
  { type: "move", from: position("A9"), to: position("B9"), promote: false },
  { type: "drop", piece: "gold", to: position("E5") },
] satisfies FourShogiAction[])("直前の手を公開の操作の形にする（$type）", (action) => {
  const { state: started } = start();
  const state: FourShogiState = {
    ...fixture({ hands: { south: { gold: 1 } } }),
    sides: started.sides,
    clock: started.clock,
  };
  const decision = game.decide(state, 3, action, ctx(20));
  assert(decision.ok && decision.events[0]);
  const played = game.apply(state, decision.events[0]);
  expect(game.view(played, spectator).lastMove).toEqual({ ...played.lastMove, action });
});

test("千日手の数え表以外を全員へ公開し、JSON の棋譜から時計も再生する", () => {
  const { started, state } = start();
  const view = game.view(state, spectator);
  expect(view).not.toHaveProperty("repetitions");
  expect(view.lastMove).toBeNull();
  expect(game.view(state, { kind: "seat", seat: 0 })).toEqual(view);
  const [action] = view.legalActions;
  assert(action !== undefined);
  const decision = game.decide(state, 3, action, ctx(20));
  assert(decision.ok);
  const events = [started, ...decision.events];
  const restored: FourShogiEvent[] = JSON.parse(JSON.stringify(events));
  expect(restored).toEqual(events);
  expect(
    replay(game, { gameId: game.id, rulesVersion: 1, seatCount: 4, settings, events: restored }),
  ).toEqual(decision.events.reduce(game.apply, state));
});

for (const { record, expected } of [agreement, lastPlayer, repetition, teamEliminated]) {
  test(`旧版の棋譜から同じ盤・持ち駒・脱落・結果を再生する（${expected.result.reason}）`, () => {
    // JSON の棋譜は旧版の判定を使って変換したもの。
    const { board, hands, discardedHands, eliminations, result } = replay(game, {
      ...record,
      gameId: game.id,
      settings: record.settings as FourShogiSettings,
      events: record.events as FourShogiEvent[],
    });
    expect({ board, hands, discardedHands, eliminations, result }).toEqual(expected);
  });
}
