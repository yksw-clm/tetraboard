import { replayMoveCount } from "@tetraboard/game-core";
import { gameRules } from "#lib/games/rules.ts";
import { lobbyGames } from "#lib/lobby/catalog.ts";
import { reversi, type ReversiEvent } from "@tetraboard/reversi";
import { assert, expect, test } from "vitest";
import { describeStep, isAutomaticEvent } from "../games/reversi/presentation";
import { eventSteps, initialStep, replayPosition, replaySteps } from "./frames";
import { replayMoves } from "./moves";
import type { ReplayRecord } from "./record";

function recordWithPass(): ReplayRecord {
  const settings = reversi.defaultSettings;
  const initial = reversi.initialState(settings, 2);
  const ctx = { now: 0, random: () => 0 };
  const events: ReversiEvent[] = [...reversi.setup(initial, ctx)];
  let state = events.reduce(reversi.apply, initial);
  // 白の (6, 0) の直後に、置ける場所がない黒のパスが入る。
  const moves = [
    [3, 2],
    [2, 2],
    [1, 2],
    [1, 1],
    [1, 0],
    [0, 0],
    [2, 3],
    [2, 0],
    [2, 1],
    [3, 1],
    [3, 0],
    [4, 0],
    [0, 1],
    [0, 2],
    [5, 4],
    [4, 1],
    [5, 0],
    [6, 0],
  ] as const;
  for (const [index, [x, y]] of moves.entries()) {
    const [seat] = reversi.pendingSeats(state);
    assert(seat !== undefined);
    const decision = reversi.decide(
      state,
      seat,
      { type: "place", x, y },
      { ...ctx, now: index + 1 },
    );
    assert(decision.ok);
    events.push(...decision.events);
    state = decision.events.reduce(reversi.apply, state);
  }
  expect(events.at(-1)?.type).toBe("passed");
  const ended = reversi.forfeit(state, 1, "resigned", { ...ctx, now: 20 });
  events.push(...ended);
  const outcome = reversi.outcome(ended.reduce(reversi.apply, state));
  assert(outcome);
  return {
    publicId: "0123456789",
    gameId: reversi.id,
    rulesVersion: reversi.rulesVersion,
    settings,
    seatCount: 2,
    startedAt: 0,
    endedAt: 20,
    viewerSeat: 1,
    viewerPremium: false,
    rated: null,
    origin: "room",
    placements: outcome.placements,
    events,
    players: [
      { kind: "cpu", level: 1 },
      { kind: "human", playerId: "member" },
    ],
  };
}

test("着手と自動パスを同じ手にまとめ、その手の最後の時刻を使う", () => {
  const record = recordWithPass();
  const events = record.events.map((event, index) =>
    index === 19 ? { ...(event as ReversiEvent), at: 19 } : event,
  );
  const replayed = { ...record, events };
  const steps = replaySteps(reversi, isAutomaticEvent, replayed);
  assert(steps);
  const positions = steps.map((step, index) => replayPosition(reversi, replayed, step, index));
  expect(positions).toHaveLength(20);
  expect(steps[0]?.events).toEqual([events[0]]);
  expect(steps[18]?.events).toEqual(events.slice(18, 20));
  const labels = replayMoves(reversi, describeStep, steps);
  expect(labels).toHaveLength(steps.length);
  expect(labels?.[0]).toEqual({ mark: "", text: "開始", move: false });
  expect(labels?.[18]).toMatchObject({ mark: "白", text: "G1", move: true, note: "黒パス" });
  expect(labels?.[19]).toMatchObject({ mark: "白", text: "投了", move: false });
  expect(positions[0]).toMatchObject({
    serverTime: 0,
    snapshot: { version: "0", pendingSeats: [0] },
  });
  expect(positions[18]).toMatchObject({
    serverTime: 19,
    snapshot: { version: "18", pendingSeats: [1], yourSeat: 1, status: "playing" },
  });
  expect(positions[19]).toMatchObject({
    serverTime: 20,
    snapshot: { version: "19", status: "finished" },
  });
});

test("規則の版が違う棋譜や規則が受理しない棋譜は再生できない", () => {
  const record = recordWithPass();
  expect(replaySteps(reversi, isAutomaticEvent, { ...record, rulesVersion: 0 })).toBeNull();
  const events = [...record.events, { type: "placed", at: 21, seat: 1, x: 0, y: 0 }];
  expect(replaySteps(reversi, isAutomaticEvent, { ...record, events })).toBeNull();
});

test("再生した順位が D1 の順位と食い違う棋譜は再生できない", () => {
  const record = recordWithPass();
  const placements = record.placements.map((placement) => ({
    ...placement,
    rank: placement.rank === 1 ? 2 : 1,
  }));
  expect(replaySteps(reversi, isAutomaticEvent, { ...record, placements })).toBeNull();
});

test("開く手は ?step= の値を手の範囲に収め、読めなければ最後の手にする", () => {
  expect(initialStep(null, 10)).toBe(10);
  expect(initialStep("3", 10)).toBe(3);
  expect(initialStep("99", 10)).toBe(10);
  expect(initialStep("-1", 10)).toBe(10);
  expect(initialStep("abc", 10)).toBe(10);
});

test("終局していない出来事の列も 1 手ずつに区切れる（練習の手の一覧）", () => {
  const record = recordWithPass();
  const playing = { ...record, events: record.events.slice(0, -1) };
  expect(replaySteps(reversi, isAutomaticEvent, playing)).toBeNull();
  const steps = eventSteps(reversi, isAutomaticEvent, playing);
  assert(steps);
  expect(steps).toHaveLength(19);
  expect(replayMoves(reversi, describeStep, steps)?.[18]).toMatchObject({
    mark: "白",
    text: "G1",
    note: "黒パス",
  });
});

test("各ゲームで保存する手数は再生の最後の step と一致する", async () => {
  const ctx = { now: 0, random: () => 0 };
  for (const game of lobbyGames) {
    const presentation = gameRules(game.id)!;
    const def = await presentation.load();
    const settings = def.defaultSettings;
    const seatCount = game.seats;
    const initial = def.initialState(settings, seatCount);
    const setup = def.setup(initial, ctx);
    const state = setup.reduce(def.apply, initial);
    const seat = def.pendingSeats(state)[0];
    assert(seat !== undefined);
    const events =
      game.id === "reversi"
        ? recordWithPass().events
        : [...setup, ...def.forfeit(state, seat, "resigned", { ...ctx, now: 1 })];
    const steps = eventSteps(def, presentation.isAutomaticEvent, { settings, seatCount, events });
    assert(steps);
    expect(replayMoveCount(def, events as { type: string }[])).toBe(steps.length - 1);
  }
});
