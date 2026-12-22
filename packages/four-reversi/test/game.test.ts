import { expect, test } from "vitest";
import { fourReversi, type FourReversiEvent } from "../src/index.ts";
import {
  applyAll,
  board,
  colors,
  ctx,
  lastEmpty,
  moveEvents,
  place,
  spectator,
  started,
  withBoard,
} from "./helpers.ts";

const game = fourReversi;
const initial = () => game.initialState(game.defaultSettings, 4);
const doubles = { ...game.defaultSettings, mode: "doubles" } as const;

test("開始前は空の盤で時計が止まっている", () => {
  const state = initial();
  expect(state.board).toEqual(Array(64).fill(null));
  expect(state.colors).toBeNull();
  expect(game.pendingSeats(state)).toEqual([]);
  expect(game.nextDeadline(state)).toBeNull();
  expect(game.outcome(state)).toBeNull();
  expect(game.view(state, spectator).legalMoves).toEqual([]);
  expect(game.decide(state, 0, place(-1, 0), ctx(0))).toEqual({ ok: false, reason: "not_started" });
});

test("抽選で色を席に割り当て、黒から色の順に打つ", () => {
  const state = initial();
  const values = [0, 0.99, 0];
  const events = game.setup(state, { now: 100, random: () => values.shift()! });
  const assigned = ["white", "blue", "red", "black"] as const;
  expect(events).toEqual([{ type: "started", at: 100, colors: assigned }]);
  expect(values).toEqual([]);
  const playing = applyAll(state, events);
  expect(playing.board).toEqual(
    board(
      [
        "........",
        "........",
        "...K....",
        "...RKB..",
        "..RWB...",
        "....W...",
        "........",
        "........",
      ],
      assigned,
    ),
  );
  expect(game.pendingSeats(playing)).toEqual([3]);
  expect(playing.clock.running).toEqual({ seat: 3, since: 100 });
  expect(game.view(playing, spectator).legalMoves).toEqual([
    { x: 2, y: 3 },
    { x: 6, y: 3 },
    { x: 2, y: 5 },
    { x: 3, y: 5 },
    { x: 4, y: 6 },
  ]);
  expect(game.view(playing, { kind: "seat", seat: 0 })).toEqual(game.view(playing, spectator));
  const moved = applyAll(playing, moveEvents(playing, 2, 3, 110));
  expect(moved.turn).toBe(0);
  expect(moved.moveCount).toBe(1);
  expect(moved.lastMove).toEqual({ x: 2, y: 3 });
});

test("二重の開始と不正な色の割り当てを拒否する", () => {
  const event = { type: "started", at: 0, colors } as const;
  expect(() => game.apply(started(), event)).toThrow("もう始まっている");
  for (const assigned of [
    [],
    ["black", "black", "red", "blue"],
    [...colors, "red"],
    [0, 1, 2, 3],
    null,
  ]) {
    expect(() => game.apply(initial(), { ...event, colors: assigned } as FourReversiEvent)).toThrow(
      "色の割り当てが不正",
    );
  }
});

test("ダブルスでも味方の石を全滅させる手を拒否する", () => {
  const state = started(doubles);
  expect(
    game.decide({ ...state, board: state.board.with(34, null) }, 0, place(2, 3), ctx(0)),
  ).toEqual({ ok: false, reason: "eliminates_player" });
});

const passBoard = board([
  "KW......",
  "BK......",
  "........",
  "........",
  "........",
  "........",
  "........",
  "......RW",
]);

test("着手で連続パスを数え直し、続く自動パスを同じ時刻で記録する", () => {
  const state = { ...withBoard(passBoard), passed: [2, 3] };
  const original = structuredClone(state);
  const events = moveEvents(state, 2, 0, 200);
  expect(events).toEqual([
    { type: "placed", at: 200, seat: 0, x: 2, y: 0 },
    { type: "passed", at: 200, seat: 1 },
    { type: "passed", at: 200, seat: 2 },
  ]);
  const afterPlaced = game.apply(state, events[0]!);
  expect(afterPlaced.turn).toBe(1);
  expect(afterPlaced.passed).toEqual([]);
  const moved = applyAll(state, events);
  expect(moved.turn).toBe(3);
  expect(moved.moveCount).toBe(1);
  expect(moved.passed).toEqual([1, 2]);
  expect(moved.clock.remainingMs).toEqual([299800, 300000, 300000, 300000]);
  expect(moved.clock.running).toEqual({ seat: 3, since: 200 });
  expect(state).toEqual(original);
});

test("空きがあっても全員がパスすると終局する", () => {
  const state = withBoard(
    board([
      "KW.KKKKK",
      "KKKKKKKK",
      "KRKKKKKK",
      "KWKKKKKK",
      "KBKKKKKK",
      "KKKKKKKK",
      "KKKKKKKK",
      "KKKKKKK.",
    ]),
  );
  const moved = applyAll(state, moveEvents(state, 2, 0, 500));
  expect(moved.end?.reason).toBe("all_passed");
  expect(moved.passed).toEqual([1, 2, 3, 0]);
  expect(moved.board[63]).toBeNull();
  expect(moved.clock.running).toBeNull();
  expect(game.nextDeadline(moved)).toBeNull();
});

test("ほかの全員がパスして同じ席に戻ると秒読みを最初から数える", () => {
  const state = withBoard(
    board([
      "KW......",
      "........",
      "........",
      "KW......",
      "........",
      "........",
      "........",
      "...W.R.B",
    ]),
    0,
    { mode: "singles", timeControl: { mainMs: 0, byoyomiMs: 30 } },
  );
  expect(game.nextDeadline(state)).toBe(30);
  const moved = applyAll(state, moveEvents(state, 2, 0, 20));
  expect(moved.passed).toEqual([1, 2, 3]);
  expect(moved.turn).toBe(0);
  expect(moved.clock.running).toEqual({ seat: 0, since: 20 });
  expect(game.nextDeadline(moved)).toBe(50);
});

test("手番の人が抜けると次の席に移り、打てない人は自動パスする", () => {
  const state = withBoard(passBoard, 1);
  const events = game.forfeit(state, 1, "resigned", ctx(25));
  expect(events).toEqual([
    { type: "forfeited", at: 25, seat: 1, reason: "resigned" },
    { type: "passed", at: 25, seat: 2 },
  ]);
  const dropped = applyAll(state, events);
  expect(dropped.turn).toBe(3);
  expect(dropped.board).toBe(state.board);
  expect(dropped.moveCount).toBe(0);
  expect(dropped.clock.running).toEqual({ seat: 3, since: 25 });
  expect(dropped.clock.remainingMs).toEqual([300000, 299975, 300000, 300000]);
});

test.each(["left", "disconnected", "timeout"] as const)(
  "手番外の %s で脱落しても時計と手番は変わらない",
  (reason) => {
    const state = { ...started(), passed: [2, 3] };
    const dropped = applyAll(state, game.forfeit(state, 1, reason, ctx(50)));
    expect(dropped.eliminated).toEqual([{ seat: 1, reason }]);
    expect(dropped.passed).toEqual([]);
    expect(dropped.turn).toBe(0);
    expect(dropped.clock).toBe(state.clock);
    expect(game.forfeit(dropped, 1, reason, ctx(55))).toEqual([]);
    const moved = applyAll(dropped, moveEvents(dropped, 2, 3, 60));
    expect(moved.turn).toBe(2);
  },
);

test("投了は手番の席だけができ、開始前と終局後には脱落できない", () => {
  expect(game.forfeit(initial(), 0, "left", ctx(1))).toEqual([]);
  expect(game.forfeit(started(), 1, "resigned", ctx(1))).toEqual([]);
  expect(game.forfeit(started(), 4, "left", ctx(1))).toEqual([]);
  const state = started(doubles);
  const end = applyAll(state, game.forfeit(state, 0, "resigned", ctx(1)));
  expect(game.forfeit(end, 1, "left", ctx(2))).toEqual([]);
  expect(game.decide(end, 1, place(-1, 0), ctx(2))).toEqual({ ok: false, reason: "game_finished" });
});

test("青の投了で全滅手の禁止が解け、白の手番まで続く", () => {
  const state = {
    ...withBoard(
      board([
        "WB......",
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "....K..R",
      ]),
      3,
    ),
    passed: [1, 2],
  };
  const events = game.forfeit(state, 3, "resigned", ctx(1));
  expect(events).toEqual([
    { type: "forfeited", at: 1, seat: 3, reason: "resigned" },
    { type: "passed", at: 1, seat: 0 },
  ]);
  const next = applyAll(state, events);
  expect(next.end).toBeNull();
  expect(next.turn).toBe(1);
  expect(next.passed).toEqual([0]);
  expect(game.view(next, spectator).legalMoves).toEqual([{ x: 2, y: 0 }]);
});

test("手番外と手番中の脱落が続いても残る二人の自動パスで終局する", () => {
  const state = {
    ...withBoard(
      board([
        "WR......",
        "........",
        "........",
        "........",
        "........",
        "........",
        "........",
        "....K..B",
      ]),
      3,
    ),
    passed: [1, 2],
  };
  const events = game.forfeit(state, 0, "left", ctx(1));
  // この局面では青に打てる手がないため、forfeit は青のパスまで返す。
  expect(events).toEqual([
    { type: "forfeited", at: 1, seat: 0, reason: "left" },
    { type: "passed", at: 1, seat: 3 },
    { type: "passed", at: 1, seat: 1 },
    { type: "passed", at: 1, seat: 2 },
  ]);
  expect(applyAll(state, events).end?.reason).toBe("all_passed");

  // 棋譜の退室だけを当てはめた直後から、青が投了する局面も確かめる。
  const dropped = game.apply(state, events[0]!);
  expect(dropped.passed).toEqual([]);
  const resignation = game.forfeit(dropped, 3, "resigned", ctx(2));
  expect(resignation).toEqual([
    { type: "forfeited", at: 2, seat: 3, reason: "resigned" },
    { type: "passed", at: 2, seat: 1 },
    { type: "passed", at: 2, seat: 2 },
  ]);
  const end = applyAll(dropped, resignation);
  expect(end.end?.reason).toBe("all_passed");
  expect(end.turn).toBeNull();
});

test("盤が埋まった時点で終局し、時計が止まる", () => {
  const state = withBoard(lastEmpty([20, 20, 12, 11]));
  const events = moveEvents(state, 7, 7, 100);
  expect(events).toEqual([{ type: "placed", at: 100, seat: 0, x: 7, y: 7 }]);
  const end = applyAll(state, events);
  expect(end.end?.reason).toBe("board_full");
  expect(end.turn).toBeNull();
  expect(end.clock.running).toBeNull();
  expect(end.clock.remainingMs[0]).toBe(299900);
  expect(game.pendingSeats(end)).toEqual([]);
  expect(game.view(end, spectator).legalMoves).toEqual([]);
  expect(game.outcome(end)?.detail.stones).toEqual([22, 19, 12, 11]);
});

test("同数の継続者は同順位になり、後に抜けた人が上になる", () => {
  const state = withBoard(lastEmpty([29, 32, 1, 1]));
  const red = applyAll(state, game.forfeit(state, 2, "left", ctx(1)));
  const blue = applyAll(red, game.forfeit(red, 3, "disconnected", ctx(2)));
  const end = applyAll(blue, moveEvents(blue, 7, 7, 3));
  expect(game.outcome(end)).toEqual({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 1 },
      { seat: 2, rank: 4 },
      { seat: 3, rank: 3 },
    ],
    detail: {
      mode: "singles",
      reason: "board_full",
      stones: [31, 31, null, null],
      eliminations: [
        { seat: 2, reason: "left" },
        { seat: 3, reason: "disconnected" },
      ],
    },
  });
});

test("継続者の同順位でも次の継続者の順位を飛ばす", () => {
  const state = withBoard(lastEmpty([29, 32, 1, 1]));
  const end = applyAll(state, moveEvents(state, 7, 7));
  expect(game.outcome(end)?.placements.map(({ rank }) => rank)).toEqual([1, 1, 3, 3]);
});

test("最後の一人が勝ち、抜けた順の逆に順位が付く", () => {
  let state = started();
  for (const seat of [1, 2, 3])
    state = applyAll(state, game.forfeit(state, seat, "left", ctx(seat)));
  expect(game.outcome(state)).toEqual({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 4 },
      { seat: 2, rank: 3 },
      { seat: 3, rank: 2 },
    ],
    detail: {
      mode: "singles",
      reason: "last_player",
      stones: [2, null, null, null],
      eliminations: [1, 2, 3].map((seat) => ({ seat, reason: "left" })),
    },
  });
  expect(state.clock.running).toBeNull();
});

test.each([
  { counts: [20, 20, 10, 13], rank: [1, 1, 1, 1] },
  { counts: [21, 19, 10, 13], rank: [1, 2, 1, 2] },
  { counts: [19, 21, 10, 13], rank: [2, 1, 2, 1] },
])("ダブルスのチーム合計で順位 $rank が決まる", ({ counts, rank }) => {
  const state = withBoard(lastEmpty(counts), 0, doubles);
  const end = applyAll(state, moveEvents(state, 7, 7));
  expect(game.outcome(end)?.placements).toEqual(
    rank.map((teamRank, seat) => ({ seat, rank: teamRank, team: seat % 2 })),
  );
});

test("ダブルスで抜けた人のチームは割り当てられた色で決まる", () => {
  const state = game.apply(game.initialState(doubles, 4), {
    type: "started",
    at: 0,
    colors: ["red", "black", "blue", "white"],
  });
  const end = applyAll(state, game.forfeit(state, 0, "left", ctx(5)));
  expect(game.outcome(end)).toEqual({
    placements: [
      { seat: 0, team: 0, rank: 2 },
      { seat: 1, team: 0, rank: 2 },
      { seat: 2, team: 1, rank: 1 },
      { seat: 3, team: 1, rank: 1 },
    ],
    detail: {
      mode: "doubles",
      reason: "team_eliminated",
      stones: [null, 2, 2, 2],
      eliminations: [{ seat: 0, reason: "left" }],
    },
  });
  expect(end.clock.running).toBeNull();
});

test("期限ちょうどで着手を拒否し、時間切れの出来事を返す", () => {
  const state = started();
  const deadline = 330000;
  expect(game.nextDeadline(state)).toBe(deadline);
  expect(game.onDeadline(state, ctx(deadline - 1))).toEqual([]);
  expect(game.decide(state, 1, place(-1, 0), ctx(deadline))).toEqual({
    ok: false,
    reason: "not_your_turn",
  });
  expect(game.decide(state, 0, place(-1, 0), ctx(deadline))).toEqual({
    ok: false,
    reason: "time_expired",
  });
  expect(game.decide(state, 0, place(2, 3), ctx(deadline - 1)).ok).toBe(true);
  const events = game.onDeadline(state, ctx(deadline));
  expect(events[0]).toEqual({ type: "forfeited", at: deadline, seat: 0, reason: "timeout" });
  const dropped = applyAll(state, events);
  expect(dropped.clock.remainingMs[0]).toBe(0);
  expect(game.nextDeadline(dropped)).toBeGreaterThan(deadline);
});

test("棋譜の不正な時刻、席、着手、パス、脱落を拒否する", () => {
  const state = started();
  const placed = { type: "placed", at: 0, seat: 0, x: 2, y: 3 } as const;
  const forfeited = { type: "forfeited", at: 0, seat: 1, reason: "left" } as const;
  for (const at of [NaN, Infinity, -Infinity])
    expect(() => game.apply(state, { ...placed, at })).toThrow("時刻が不正");
  for (const seat of [-1, 4, 1.5])
    expect(() => game.apply(state, { ...placed, seat })).toThrow("席が不正");
  expect(() => game.apply(state, { ...placed, seat: 1 })).toThrow("手番ではない");
  expect(() => game.apply(state, { ...placed, x: 3 })).toThrow("occupied");
  expect(() => game.apply(state, { type: "passed", at: 0, seat: 0 })).toThrow("打てる手がある");
  expect(() => game.apply(state, { type: "passed", at: 0, seat: 1 })).toThrow("手番ではない");
  expect(() => game.apply(initial(), forfeited)).toThrow("まだ始まっていない");
  expect(() => game.apply(state, { ...forfeited, reason: "resigned" })).toThrow("手番ではない");
  expect(() => game.apply(game.apply(state, forfeited), forfeited)).toThrow("すでに抜けている");
  expect(() => game.apply(game.apply(started(doubles), forfeited), placed)).toThrow("終局している");
});

test("設定のモードと時間の境界を検証する", () => {
  expect(game.parseSettings(game.defaultSettings)).toEqual(game.defaultSettings);
  expect(game.parseSettings({ mode: "doubles", timeControl: { mainMs: 0, byoyomiMs: 1 } })).toEqual(
    { mode: "doubles", timeControl: { mainMs: 0, byoyomiMs: 1 } },
  );
  expect(
    game.parseSettings({ mode: "singles", timeControl: { mainMs: 86400000, byoyomiMs: 0 } }),
  ).not.toBeNull();
  for (const input of [null, {}, { mode: "other" }, { mode: "doubles" }])
    expect(game.parseSettings(input)).toBeNull();
  for (const [mainMs, byoyomiMs] of [
    [0, 0],
    [-1, 1],
    [1.5, 1],
    [86400001, 1],
    [1, Infinity],
    ["0", 1],
  ]) {
    expect(game.parseSettings({ mode: "singles", timeControl: { mainMs, byoyomiMs } })).toBeNull();
  }
});

test("操作は整数の座標を受け取り、盤の範囲は着手時に検証する", () => {
  expect(game.parseAction(place(0, 7))).toEqual(place(0, 7));
  expect(game.parseAction(place(-1, 8))).toEqual(place(-1, 8));
  expect(game.decide(started(), 0, place(-1, 8), ctx(0))).toEqual({
    ok: false,
    reason: "out_of_bounds",
  });
  for (const input of [
    null,
    {},
    { type: "pass" },
    { type: "place", x: "0", y: 1 },
    place(1.5, 2),
    place(1, NaN),
  ]) {
    expect(game.parseAction(input)).toBeNull();
  }
});

test("開始時に席ごとの手番を記録する", () => {
  const before = game.initialState(game.defaultSettings, 4);
  expect(game.turnOrder?.(before)).toBeNull();
  const setup = game.setup(before, { now: 10, random: () => 0 });
  const state = setup.reduce(game.apply, before);
  const [seat] = game.pendingSeats(state);
  const order = game.turnOrder?.(state);
  expect(order?.[seat!]).toBe(1);
  expect(order?.toSorted()).toEqual([1, 2, 3, 4]);
  const [move] = game.view(state, spectator).legalMoves;
  const moved = applyAll(state, moveEvents(state, move!.x, move!.y, 11));
  expect(order?.[game.pendingSeats(moved)[0]!]).toBe(2);
  expect(game.turnOrder?.(moved)).toEqual(order);
});
