import type { ForfeitReason } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import {
  activeSeats,
  colors,
  fourGomoku as game,
  legalMoves,
  teamForColor,
  type Color,
  type FourGomokuEvent,
  type FourGomokuState,
  type Standing,
} from "../src/index.ts";

const ctx = { now: 10, random: () => 0 };
const settings = game.defaultSettings;
const initial = game.initialState(settings, 4);

function start(
  mode: FourGomokuState["mode"] = "singles",
  assigned: readonly Color[] = colors,
): FourGomokuState {
  return game.apply(game.initialState({ ...settings, mode }, 4), {
    type: "started",
    at: 0,
    colors: assigned,
  });
}

function play(state: FourGomokuState, x: number, y: number): FourGomokuState {
  const seat = state.turn!;
  const decision = game.decide(state, seat, { type: "place", x, y }, ctx);
  if (!decision.ok) throw new Error(decision.reason);
  expect(decision.events).toEqual([{ type: "placed", at: ctx.now, seat, x, y }]);
  return game.apply(state, decision.events[0]!);
}

function drop(state: FourGomokuState, seat: number, reason: ForfeitReason = "left") {
  const events = game.forfeit(state, seat, reason, ctx);
  expect(events).toEqual([{ type: "forfeited", at: ctx.now, seat, reason }]);
  return game.apply(state, events[0]!);
}

function withStones(
  state: FourGomokuState,
  stones: readonly (readonly [x: number, y: number, seat: number])[],
): FourGomokuState {
  const board = [...state.board];
  for (const [x, y, seat] of stones) board[y * 15 + x] = seat;
  return { ...state, board };
}

function nearlyFull(state: FourGomokuState): FourGomokuState {
  const board = state.board.map((cell, i) => {
    if (cell !== null) return cell;
    const offset = ((i % 15) + 2 * Math.floor(i / 15)) % 4;
    return state.mode === "singles" ? offset : offset < 2 ? 0 : 1;
  });
  return { ...state, board: [...board.slice(0, -1), null] };
}

function checkRanks(state: FourGomokuState, ranks: readonly number[]) {
  const outcome = game.outcome(state);
  expect(outcome?.placements).toEqual(ranks.map((rank, seat) => ({ seat, rank })));
  expect(outcome?.detail).toEqual({
    mode: state.mode,
    reason: state.end?.reason,
    seatReasons: ranks.map((_, seat) => state.standings.find((s) => s.seat === seat)!.reason),
    lines: state.lines,
  });
}

test("設定、操作の読み取り、色の抽選と色順の手番", () => {
  expect(game).toMatchObject({
    id: "four-gomoku",
    rulesVersion: 1,
    seats: { min: 4, max: 4 },
    rating: "none",
  });
  expect(settings).toEqual({
    mode: "singles",
    timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
  });
  expect(game.parseSettings(settings)).toEqual(settings);
  expect(game.parseSettings({ ...settings, mode: "doubles" })).toEqual({
    ...settings,
    mode: "doubles",
  });
  expect(game.parseSettings({ ...settings, mode: "other" })).toBeNull();
  expect(game.parseSettings({ ...settings, timeControl: null })).toBeNull();
  expect(game.parseAction({ type: "pass" })).toBeNull();
  expect(game.parseAction({ type: "place", x: 0.5, y: 1 })).toBeNull();
  expect(game.parseAction({ type: "place", x: 15, y: 1 })).toEqual({ type: "place", x: 15, y: 1 });
  const events = game.setup(initial, ctx);
  expect(events).toEqual([{ type: "started", at: 10, colors: ["white", "red", "blue", "black"] }]);
  let state = game.apply(initial, events[0]!);
  expect(legalMoves(initial)).toEqual([]);
  expect(legalMoves(state)).toHaveLength(225);
  expect(game.view(state, { kind: "spectator" })).toBe(state);
  for (const [x, seat] of [3, 0, 1, 2, 3].entries()) {
    expect(game.pendingSeats(state)).toEqual([seat]);
    state = play(state, x, 0);
  }
  expect(state.board.slice(0, 5)).toEqual([3, 0, 1, 2, 3]);
  expect(state.lastMove).toEqual({ x: 4, y: 0 });
  expect(state.lastMoves).toEqual([1, 2, 3, 4].map((x) => ({ x, y: 0 })));
  expect(legalMoves(state)).toHaveLength(220);
});

test("着手の拒否理由を順に調べ、状態を変えない", () => {
  const started = start();
  const previous = structuredClone(started);
  const state = play(started, 0, 0);
  const action = { type: "place", x: 0, y: 0 } as const;
  const decide = (position: FourGomokuState, seat: number, x: number, now = ctx.now) =>
    game.decide(position, seat, { ...action, x }, { ...ctx, now });
  expect(started).toEqual(previous);
  expect(game.outcome(state)).toBeNull();
  expect(decide(initial, 0, -1)).toEqual({ ok: false, reason: "not_started" });
  expect(decide(state, 0, -1, 400_000)).toEqual({ ok: false, reason: "not_your_turn" });
  expect(decide(state, 1, -1, 330_010)).toEqual({ ok: false, reason: "time_expired" });
  for (const x of [-1, 15, 0.5])
    expect(decide(state, 1, x)).toEqual({ ok: false, reason: "out_of_bounds" });
  expect(decide(state, 1, 0)).toEqual({ ok: false, reason: "occupied" });
  expect(decide(drop(start("doubles"), 0), 1, -1)).toEqual({ ok: false, reason: "game_finished" });
});

const lineCases = (
  [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ] as const
).flatMap(([dx, dy]) => [5, 6].map((length) => [dx, dy, length] as const));
test.each(lineCases)("方向 (%s, %s) の %s 連は両端が塞がっていても完成", (dx, dy, length) => {
  const line = Array.from({ length }, (_, i) => ({ x: 2 + i * dx, y: 7 + i * dy }));
  const state = withStones(start(), [
    ...line.filter((_, i) => i !== 2).map(({ x, y }) => [x, y, 0] as const),
    [2 - dx, 7 - dy, 2],
    [2 + length * dx, 7 + length * dy, 3],
  ]);
  const before = structuredClone(state);
  const { x, y } = line[2]!;
  const next = play(state, x, y);
  expect(next.lines).toEqual([line]);
  expect(next.standings).toEqual([{ seat: 0, rank: 1, reason: "five" }]);
  expect(next.turn).toBe(1);
  expect(activeSeats(next)).toEqual([1, 2, 3]);
  expect(state).toEqual(before);
});

test("黒・白・赤が順に完成し、青には残った順位を与える", () => {
  let state = start();
  for (let x = 0; x < 5; x++)
    for (let seat = 0; seat < (x === 4 ? 3 : 4); seat++) state = play(state, x, seat * 2);
  expect(state.end?.reason).toBe("ranked");
  expect(state.standings.map((s) => s.reason)).toEqual(["five", "five", "five", "last_player"]);
  checkRanks(state, [1, 2, 3, 4]);
});

test("黒の完成、赤の投了、白の完成の順に上下から順位を確定", () => {
  let state = withStones(start(), [
    ...Array.from(
      { length: 4 },
      (_, x) =>
        [
          [x, 0, 0],
          [x, 2, 1],
        ] as const,
    ).flat(),
    [0, 4, 2],
  ]);
  state = play(state, 4, 0);
  expect(game.forfeit(state, 0, "left", ctx)).toEqual([]);
  state = play(state, 8, 8);
  state = drop(state, 2, "resigned");
  expect(state.board[4 * 15]).toBe(2);
  expect(state.turn).toBe(3);
  state = play(state, 9, 9);
  state = play(state, 4, 2);
  expect(state.end?.reason).toBe("ranked");
  expect(state.standings).toEqual([
    { seat: 0, rank: 1, reason: "five" },
    { seat: 2, rank: 4, reason: "resigned" },
    { seat: 1, rank: 2, reason: "five" },
    { seat: 3, rank: 3, reason: "last_player" },
  ]);
  checkRanks(state, [1, 2, 4, 3]);
});

const won: Standing = { seat: 0, rank: 1, reason: "five" };
const resigned: Standing = { seat: 2, rank: 4, reason: "resigned" };

test.each([
  [[], [1, 1, 1, 1]],
  [[won], [1, 2, 2, 2]],
  [[resigned], [1, 1, 4, 1]],
  [
    [won, resigned],
    [1, 2, 4, 2],
  ],
] as const)("満盤で確定済みの順位を保ち同順位を付ける (%j)", (standings, ranks) => {
  const base = start();
  let state = withStones(
    base,
    Array.from({ length: 4 }, (_, x) => [x, 0, 0] as const),
  );
  if (standings.some((s) => s.reason === "five")) state = play(state, 4, 0);
  if (standings.some((s) => s.reason === "resigned")) {
    while (state.turn !== 2) state = play(state, state.turn!, 8);
    state = drop(state, 2, "resigned");
  }
  const next = play(nearlyFull(state), 14, 14);
  expect(next.end?.reason).toBe("board_full");
  expect(next.standings.slice(0, standings.length)).toEqual(standings);
  checkRanks(next, ranks);
});

test("勝ち抜けた石は盤に残り、白の連をつながない", () => {
  let state = withStones(start(), [
    [1, 0, 0],
    [1, 1, 0],
    [1, 3, 0],
    [1, 4, 0],
    [0, 2, 1],
    [2, 2, 1],
    [3, 2, 1],
    [4, 2, 1],
  ]);
  state = play(state, 1, 2);
  state = play(state, 5, 2);
  expect(state.board[31]).toBe(0);
  expect(state.lines).toHaveLength(1);
  expect(state.standings).toEqual([won]);
});

test("一手で交差する二本の連を記録し、順位は一つだけ付ける", () => {
  const stones = [3, 4, 6, 7].flatMap(
    (n) =>
      [
        [n, 5, 0],
        [5, n, 0],
      ] as const,
  );
  const next = play(withStones(start(), stones), 5, 5);
  expect(next.lines).toEqual([
    [3, 4, 5, 6, 7].map((x) => ({ x, y: 5 })),
    [3, 4, 5, 6, 7].map((y) => ({ x: 5, y })),
  ]);
  expect(next.standings).toEqual([won]);
});

test.each([false, true])("最後の空点では完成、残り一人、満盤の順に判定する (%s)", (twoActive) => {
  let state = start();
  if (twoActive) state = drop(drop(state, 3), 2);
  const stones = [10, 11, 12, 13].map((x) => [x, 14, 0] as const);
  const next = play(withStones(nearlyFull(state), stones), 14, 14);
  expect(next.standings.find((s) => s.seat === 0)).toEqual(won);
  expect(next.lines[0]).toHaveLength(5);
  expect(next.end?.reason).toBe(twoActive ? "ranked" : "board_full");
  expect(next.standings.find((s) => s.seat === 1)?.reason).toBe(
    twoActive ? "last_player" : "board_full",
  );
  checkRanks(next, twoActive ? [1, 2, 3, 4] : [1, 2, 2, 2]);
});

test.each([
  [[0, 2, 0, 2], true],
  [[0, 0, 0, 0], true],
  [[0, 2, 1, 2], false],
] as const)("ダブルスで色の組み合わせ %j を判定する", (stones, wins) => {
  const state = play(
    withStones(
      start("doubles"),
      stones.map((seat, x) => [x, 0, seat]),
    ),
    4,
    0,
  );
  expect(state.end?.reason).toBe(wins ? "five" : undefined);
  expect(state.lines).toHaveLength(wins ? 1 : 0);
  expect(state.standings).toEqual([]);
  expect(game.outcome(state)?.placements).toEqual(
    wins
      ? [
          { seat: 0, rank: 1, team: 0 },
          { seat: 1, rank: 2, team: 1 },
          { seat: 2, rank: 1, team: 0 },
          { seat: 3, rank: 2, team: 1 },
        ]
      : undefined,
  );
});

const eliminationCases = colors.flatMap((_, seat) =>
  (["resigned", "left", "timeout", "disconnected"] as const).map(
    (reason) => [seat, reason] as const,
  ),
);

test.each(eliminationCases)("ダブルスの席 %s の脱落 %s でチーム敗北", (seat, reason) => {
  const assigned = ["red", "black", "blue", "white"] as const;
  let state = start("doubles", assigned);
  if (reason === "resigned") {
    while (state.turn !== seat) state = play(state, state.turn!, 0);
  }
  state = drop(state, seat, reason);
  expect(state.end?.reason).toBe("team_eliminated");
  expect(state.clock.running).toBeNull();
  expect(state.standings).toEqual([]);
  expect(game.outcome(state)?.placements).toEqual(
    assigned.map((color, index) => ({
      seat: index,
      team: teamForColor[color],
      rank: teamForColor[color] === teamForColor[assigned[seat]!] ? 2 : 1,
    })),
  );
  expect(game.outcome(state)?.detail.seatReasons).toEqual(
    assigned.map((_, index) => (index === seat ? reason : null)),
  );
});

test("ダブルスは満盤で引分、最後の空点での完成は優先", () => {
  const state = nearlyFull(start("doubles"));
  const draw = play(state, 14, 14);
  expect(draw.end?.reason).toBe("board_full");
  expect(game.outcome(draw)?.placements.map((p) => p.rank)).toEqual([1, 1, 1, 1]);
  const stones = [10, 11, 12, 13].map((x) => [x, 14, 2] as const);
  expect(play(withStones(state, stones), 14, 14).end?.reason).toBe("five");
});

test("手番外の脱落は時計を変えず、三人脱落で残った席を一位にする", () => {
  const state = start();
  expect(game.forfeit(initial, 0, "left", ctx)).toEqual([]);
  expect(game.forfeit(state, 1, "resigned", ctx)).toEqual([]);
  expect(game.nextDeadline(state)).toBe(330_000);
  const dropped = drop(state, 1);
  expect(dropped.turn).toBe(0);
  expect(dropped.clock).toBe(state.clock);
  expect(game.forfeit(dropped, 1, "left", ctx)).toEqual([]);
  const finished = drop(drop(dropped, 2), 3);
  expect(finished.end?.reason).toBe("last_player");
  expect(finished.standings.at(-1)).toEqual({ seat: 0, rank: 1, reason: "last_player" });
  expect(finished.turn).toBeNull();
  expect(finished.clock.running).toBeNull();
  expect(game.nextDeadline(finished)).toBeNull();
  expect(game.forfeit(finished, 0, "left", ctx)).toEqual([]);
  expect(legalMoves(finished)).toEqual([]);
  checkRanks(finished, [1, 4, 3, 2]);
});

test("期限ちょうどに手番の席が時間切れし、次の継続席に時計を渡す", () => {
  const state = drop(start(), 1);
  expect(game.onDeadline(state, { ...ctx, now: 329_999 })).toEqual([]);
  const events = game.onDeadline(state, { ...ctx, now: 330_000 });
  expect(events).toEqual([{ type: "forfeited", at: 330_000, seat: 0, reason: "timeout" }]);
  const next = game.apply(state, events[0]!);
  expect(next.turn).toBe(2);
  expect(next.clock.running).toEqual({ seat: 2, since: 330_000 });
  expect(next.clock.remainingMs).toEqual([0, 300_000, 300_000, 300_000]);
  expect(game.nextDeadline(next)).toBe(660_000);
});

test("規則に合わない出来事を再生できない", () => {
  const state = play(start(), 0, 0);
  const placed = { type: "placed", at: 20, seat: 1, x: 1, y: 0 } as const;
  const forfeited = { type: "forfeited", at: 20, seat: 0, reason: "left" } as const;
  const invalidEvents: readonly FourGomokuEvent[] = [
    { type: "started", at: 20, colors },
    { ...placed, at: Infinity },
    { ...placed, seat: 0 },
    { ...placed, seat: 4 },
    { ...placed, x: 0 },
    { ...placed, x: 0.5 },
    { ...forfeited, reason: "resigned" },
    { ...forfeited, reason: "invalid" as ForfeitReason },
  ];
  for (const event of invalidEvents)
    expect(() => game.apply(state, event)).toThrow("四人五目並べの出来事が規則に合いません");
  expect(() => game.apply(initial, placed)).toThrow("まだ始まっていない");
  expect(() =>
    game.apply(initial, { type: "started", at: 0, colors: ["black", "white", "red", "red"] }),
  ).toThrow("色の割り当てが不正");
  expect(() => game.apply(drop(state, 0), forfeited)).toThrow("すでに抜けている");
  expect(() => game.apply(drop(start("doubles"), 0), placed)).toThrow("終局している");
});

test("開始時に席ごとの手番を記録する", () => {
  const before = game.initialState(game.defaultSettings, 4);
  expect(game.turnOrder?.(before)).toBeNull();
  const setup = game.setup(before, { now: 10, random: () => 0 });
  let state = setup.reduce(game.apply, before);
  const [seat] = game.pendingSeats(state);
  const order = game.turnOrder?.(state);
  expect(order?.[seat!]).toBe(1);
  expect(order?.toSorted()).toEqual([1, 2, 3, 4]);
  for (let next = 2; next <= 4; next++) {
    state = play(state, next - 2, 0);
    expect(order?.[game.pendingSeats(state)[0]!]).toBe(next);
    expect(game.turnOrder?.(state)).toEqual(order);
  }
});
