import { expect, test } from "vitest";
import { DIRECTIONS, gomoku, legalMoves, type GomokuRejection, type Square } from "../src/index.ts";
import {
  applyAll,
  board,
  center,
  cross,
  ctx,
  move,
  moveEvents,
  overline,
  place,
  rowsBoard,
  started,
  threeAndFour,
  twoFours,
  withBoard,
  type Point,
} from "./helpers.ts";

test("設定と操作を検証し、余分なキーを落とす", () => {
  const timeControl = { mainMs: 1000, byoyomiMs: 500 };
  expect(gomoku.defaultSettings).toEqual({
    forbiddenRules: true,
    timeControl: { mainMs: 300_000, byoyomiMs: 30_000 },
  });
  expect(
    gomoku.parseSettings({
      forbiddenRules: false,
      timeControl: { ...timeControl, extra: true },
      extra: 1,
    }),
  ).toEqual({ forbiddenRules: false, timeControl });
  for (const input of [
    null,
    { timeControl },
    { forbiddenRules: "true", timeControl },
    {
      forbiddenRules: true,
      timeControl: { mainMs: 0, byoyomiMs: 0 },
    },
  ])
    expect(gomoku.parseSettings(input)).toBeNull();
  expect(gomoku.parseAction({ ...place(center), extra: 1 })).toEqual(place(center));
  for (const input of [null, { type: "pass" }, { type: "place", x: 0.5, y: 0 }]) {
    expect(gomoku.parseAction(input)).toBeNull();
  }
});

test("黒の席を抽選し、空の盤から交互に置く", () => {
  const initial = gomoku.initialState(gomoku.defaultSettings, 2);
  expect(gomoku.pendingSeats(initial)).toEqual([]);
  expect(legalMoves(initial)).toEqual([]);
  expect(gomoku.outcome(initial)).toBeNull();
  expect(gomoku.setup(initial, ctx(10, 0.49))).toEqual([{ type: "started", at: 10, black: 0 }]);
  const events = gomoku.setup(initial, ctx(10, 0.5));
  expect(events).toEqual([{ type: "started", at: 10, black: 1 }]);
  const first = applyAll(initial, events);
  expect(gomoku.pendingSeats(first)).toEqual([1]);
  expect(legalMoves(first)).toHaveLength(225);
  expect(legalMoves(first).slice(14, 16)).toEqual([
    { x: 14, y: 0 },
    { x: 0, y: 1 },
  ]);
  const second = move(first, center, 11);
  const third = move(second, { x: 8, y: 7 }, 12);
  expect(third).toMatchObject({ turn: 1, moveCount: 2, lastMove: { x: 8, y: 7 } });
  expect(third.board.slice(112, 114)).toEqual([1, 0]);
  expect(first.board.every((cell) => cell === null)).toBe(true);
  expect(gomoku.view(third, { kind: "spectator" })).toBe(third);
});

test("開始前・終局後・手番違い・時間切れ・盤外・着手済みを順に拒否する", () => {
  const active = started();
  const initial = gomoku.initialState(gomoku.defaultSettings, 2);
  const occupied = move(active, center);
  const finished = applyAll(active, gomoku.forfeit(active, 0, "resigned", ctx()));
  const cases = [
    [initial, 1, center, 0, "not_started"],
    [finished, 1, center, 0, "game_finished"],
    [active, 1, { x: -1, y: 7 }, 330_000, "not_your_turn"],
    [active, 0, { x: -1, y: 7 }, 330_000, "time_expired"],
    ...[-1, 15, 1.5, NaN].map((x) => [active, 0, { x, y: 0 }, 0, "out_of_bounds"] as const),
    [occupied, 1, center, 0, "occupied"],
  ] as const;

  for (const [state, seat, square, now, reason] of cases) {
    const before = structuredClone(state);
    expect(gomoku.decide(state, seat, place(square), ctx(now))).toEqual({ ok: false, reason });
    expect(state).toEqual(before);
  }
});

const diagonalOverline = [
  [3, 3],
  [4, 4],
  [5, 5],
  [6, 6],
  [8, 8],
] as const;
const oneDirectionTwoFours = [
  [4, 7],
  [6, 7],
  [8, 7],
  [10, 7],
] as const;
const forbiddenCases: readonly (readonly [GomokuRejection, readonly Point[]])[] = [
  ["double_three", cross],
  ["double_four", twoFours],
  ["overline", overline],
  ["double_three_double_four", threeAndFour],
  ["double_three_overline", [...cross, ...diagonalOverline]],
  ["double_four_overline", [...twoFours, ...diagonalOverline]],
  [
    "double_three_double_four_overline",
    [...oneDirectionTwoFours, ...diagonalOverline, [7, 6], [7, 8], [6, 8], [8, 6]],
  ],
];

test.each(forbiddenCases)("禁手 %s を拒否して状態を保つ", (reason, stones) => {
  const state = withBoard(board(stones));
  const before = structuredClone(state);
  expect(gomoku.decide(state, 0, place(center), ctx())).toEqual({ ok: false, reason });
  expect(state).toEqual(before);
  expect(legalMoves(state)).not.toContainEqual(center);
  expect(gomoku.decide(withBoard(board([], stones), 1), 1, place(center), ctx()).ok).toBe(true);
  expect(gomoku.decide(withBoard(state.board, 0, false), 0, place(center), ctx()).ok).toBe(true);
});

test.each(DIRECTIONS)("盤端の五連を確定する (%j)", ({ x: dx, y: dy }) => {
  const line = Array.from({ length: 5 }, (_, i) => ({
    x: i * dx,
    y: (dy < 0 ? 4 : 0) + i * dy,
  }));
  const stones = line.slice(0, 4).map(({ x, y }): Point => [x, y]);
  const end = move(withBoard(board(stones)), line[4]!);
  expect(end.end).toEqual({ reason: "five", winner: 0, lines: [line] });
  expect(gomoku.outcome(end)).toEqual({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 2 },
    ],
    detail: { reason: "five", stones: [5, 0], lines: [line], eliminations: [] },
  });
});

test.each([
  ["禁手なしの黒", "WKKK.KKW", 0, false],
  ["禁手ありの白", "KWWW.WWK", 1, true],
] as const)("%sは両端を塞がれた長連の全体で勝つ", (_name, row, winner, rules) => {
  const state = withBoard(rowsBoard([row]), winner, rules);
  const lines = [[1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 0 }))];
  expect(move(state, { x: 4, y: 0 }).end).toEqual({ reason: "five", winner, lines });
});

test("黒の五連と長連が同時に成立したら五連だけを記録する", () => {
  const vertical = [3, 4, 5, 6].map((y): Point => [7, y]);
  const state = withBoard(board([...overline, ...vertical]));
  expect(move(state, center).end).toEqual({
    reason: "five",
    winner: 0,
    lines: [[3, 4, 5, 6, 7].map((y) => ({ x: 7, y }))],
  });
});

test("二方向で同時に成立した五連を両方記録する", () => {
  const vertical = [5, 6, 8, 9].map((y): Point => [7, y]);
  const horizontal = [5, 6, 8, 9].map((x): Point => [x, 7]);
  const state = withBoard(board([...vertical, ...horizontal]));
  expect(move(state, center).end).toEqual({
    reason: "five",
    winner: 0,
    lines: [[5, 6, 7, 8, 9].map((x) => ({ x, y: 7 })), [5, 6, 7, 8, 9].map((y) => ({ x: 7, y }))],
  });
});

test("最後の空点で勝ちが成立したら満盤の引分より優先する", () => {
  const cells = board([]);
  cells.fill(0);
  cells[0] = null;
  expect(move(withBoard(cells, 0, false), { x: 0, y: 0 }).end?.reason).toBe("five");
});

test("五連のない満盤は引分で、石数に関係なく両者が一位になる", () => {
  const cells = rowsBoard(
    Array.from({ length: 15 }, (_row, y) =>
      Array.from({ length: 15 }, (_, x) => ((x + 2 * y) % 4 < 2 ? "K" : "W")).join(""),
    ),
  );
  cells[0] = null;
  const end = move(withBoard(cells), { x: 0, y: 0 });
  expect(end.end).toEqual({ reason: "board_full" });
  expect(gomoku.outcome(end)).toEqual({
    placements: [
      { seat: 0, rank: 1 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason: "board_full", stones: [113, 112], lines: [], eliminations: [] },
  });
});

test("黒の空点が禁手だけなら着手に続けて打てない出来事を返す", () => {
  const cells = board([]);
  cells.fill(0);
  cells[112] = null;
  cells[224] = null;
  const state = withBoard(cells, 1);
  const corner: Square = { x: 14, y: 14 };
  const events = moveEvents(state, corner, 20);
  expect(events).toEqual([
    { type: "placed", at: 20, seat: 1, ...corner },
    { type: "blocked", at: 20, seat: 0 },
  ]);
  const end = applyAll(state, events);
  expect(end).toMatchObject({
    moveCount: 224,
    lastMove: corner,
    turn: null,
    clock: { running: null },
  });
  expect(end.end).toEqual({ reason: "no_legal_moves", loser: 0 });
  expect(gomoku.outcome(end)).toEqual({
    placements: [
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ],
    detail: { reason: "no_legal_moves", stones: [223, 1], lines: [], eliminations: [] },
  });

  const distant = [...cells];
  distant[0] = null;
  distant[1] = distant[15] = distant[16] = 1;
  const continued = move(withBoard(distant, 1), corner);
  expect(continued.end).toBeNull();
  expect(legalMoves(continued)).toEqual([{ x: 0, y: 0 }]);
});

test("壊れた出来事の再生を拒否する", () => {
  const state = started();
  const placed = { type: "placed", at: 0, seat: 0, ...center } as const;
  const forfeited = { type: "forfeited", at: 0, seat: 0, reason: "left" } as const;
  const end = gomoku.apply(state, forfeited);
  for (const [input, event] of [
    [state, { type: "started", at: 0, black: 1 }],
    [state, { ...placed, seat: 1 }],
    [state, { ...placed, x: 15 }],
    [withBoard(board([[7, 7]])), placed],
    [withBoard(board(cross)), placed],
    [state, { type: "blocked", at: 0, seat: 0 }],
    [end, placed],
    [end, { type: "blocked", at: 0, seat: 0 }],
    [end, forfeited],
  ] as const) {
    expect(() => gomoku.apply(input, event)).toThrow(JSON.stringify(event));
  }
});

test.each(["resigned", "left", "timeout", "disconnected"] as const)(
  "脱落理由 %s を保存して時計を止める",
  (reason) => {
    const initial = gomoku.initialState(gomoku.defaultSettings, 2);
    const state = move(started(), center, 1);
    expect(gomoku.forfeit(initial, 0, reason, ctx())).toEqual([]);
    const seats = reason === "resigned" ? [1] : [0, 1];
    for (const seat of seats) {
      const events = gomoku.forfeit(state, seat, reason, ctx(3));
      expect(events).toEqual([{ type: "forfeited", at: 3, seat, reason }]);
      const end = applyAll(state, events);
      expect(end).toMatchObject({
        moveCount: 1,
        lastMove: center,
        turn: null,
        clock: { running: null },
        end: { reason: "last_player", loser: seat, forfeit: reason },
      });
      expect(end.board).toEqual(state.board);
      expect(gomoku.pendingSeats(end)).toEqual([]);
      expect(gomoku.forfeit(end, seat, reason, ctx(4))).toEqual([]);
      expect(gomoku.outcome(end)).toEqual({
        placements: [0, 1].map((other) => ({ seat: other, rank: other === seat ? 2 : 1 })),
        detail: {
          reason: "last_player",
          stones: [1, 0],
          lines: [],
          eliminations: [{ seat, reason }],
        },
      });
    }
  },
);

test("手番ではない席の投了を受け付けない", () => {
  expect(gomoku.forfeit(started(), 1, "resigned", ctx())).toEqual([]);
});

test("着手時刻で時計を渡し、期限ちょうどに手番の席を時間切れにする", () => {
  const settings = { ...gomoku.defaultSettings, timeControl: { mainMs: 100, byoyomiMs: 10 } };
  const initial = gomoku.initialState(settings, 2);
  expect(gomoku.nextDeadline(initial)).toBeNull();
  expect(gomoku.onDeadline(initial, ctx(1000))).toEqual([]);
  const state = started(1, settings);
  expect(gomoku.nextDeadline(state)).toBe(110);
  const next = move(state, center, 30);
  expect(next.clock).toMatchObject({ remainingMs: [100, 70], running: { seat: 0, since: 30 } });
  expect(gomoku.nextDeadline(next)).toBe(140);
  expect(gomoku.onDeadline(next, ctx(139))).toEqual([]);
  const events = gomoku.onDeadline(next, ctx(140));
  expect(events).toEqual([{ type: "forfeited", at: 140, seat: 0, reason: "timeout" }]);
  const end = applyAll(next, events);
  expect(end.clock).toMatchObject({ remainingMs: [0, 70], running: null });
  expect(gomoku.nextDeadline(end)).toBeNull();
  expect(gomoku.onDeadline(end, ctx(141))).toEqual([]);
});

test("開始時に席ごとの手番を記録する", () => {
  const before = gomoku.initialState(gomoku.defaultSettings, 2);
  expect(gomoku.turnOrder?.(before)).toBeNull();
  const setup = gomoku.setup(before, { now: 10, random: () => 0.75 });
  const state = setup.reduce(gomoku.apply, before);
  const [seat] = gomoku.pendingSeats(state);
  const order = gomoku.turnOrder?.(state);
  expect(order?.[seat!]).toBe(1);
  expect(order?.toSorted()).toEqual([1, 2]);
});
