import { expect, test } from "vitest";
import { ADVANTAGE_RANGE, assessReversi, assessReversiSequence } from "../src/cpu/assess.ts";
import { reversi, type ReversiState } from "../src/index.ts";

const initial = reversi.initialState(reversi.defaultSettings, 2);
const started = reversi.apply(initial, { type: "started", at: 0, black: 0 });

function result(state: ReversiState): number {
  const stones = reversi.outcome(state)!.detail.stones;
  return stones[state.black!]! - stones[1 - state.black!]!;
}

test.each(["board_full", "all_passed"] as const)("%s の点は終局時の石の差", (reason) => {
  const board = Array.from({ length: 64 }, (_, index) =>
    index < 40 ? 1 : reason === "board_full" || index < 43 ? 0 : null,
  );
  const state = { ...started, board, black: 1, turn: null, end: { reason } };
  expect(assessReversi(state)).toEqual({ score: result(state), exact: true });
  expect(result(state)).toBe(reason === "board_full" ? 16 : 37);
});

test("開始前と投了・時間切れ・切断の終局には点を出さない", () => {
  expect(assessReversi(initial)).toBeNull();
  for (const forfeit of ["resigned", "timeout", "disconnected"] as const) {
    const state = reversi.apply(started, { type: "forfeited", at: 0, seat: 0, reason: forfeit });
    expect(assessReversi(state)).toBeNull();
  }
});

test("自動パスの前からでも、最後の一手を読み切る", () => {
  // 白は打てない。黒が A1 に打って B1 を返すと黒 63、白 0、H8 は空きのまま。
  const board = Array.from({ length: 64 }, (_, i) =>
    i === 0 || i === 63 ? null : i === 1 ? 1 : 0,
  );
  expect(assessReversi({ ...started, board, turn: 1 })).toEqual({ score: 63, exact: true });
  expect(assessReversi({ ...started, board, turn: 0, black: 1 })).toEqual({
    score: -63,
    exact: true,
  });
});

const replays = [
  "f5 d6 c3 f4 e6 f3 e3 f7 g5 f6 g6 g4 g7 d2 e2 d1 c1 h6 h5 h4 f8 d3 e7 h8 h7 e8 d8 g8 d7 c8 c4 b1 c2 b5 c5 b6 c6 b4 c7 b3 a6 a5 a4 a3 a2 b7 f1 f2 e1 g1 a8 a7 b8 a1 b2 g2 h2 h3 g3 h1",
  "f5 f4 e3 f6 c4 d3 e6 f3 g5 g6 g4 h5 f7 e7 d6 h4 h6 h7 f8 e8 g3 g8 d7 c3 f2 d8 c8 b8 c7 h3 c5 e2 c2 c6 b6 e1 d2 d1 c1 a6 f1 g2 g1 h2 b7 b5 g7 a8 b4 h1 a4 a5 a7 a3 b3 b2 a1 b1 a2 h8",
];
const withPass =
  "e6 f4 e3 d6 c6 d7 c8 f2 d3 c5 g3 f3 c4 g5 g4 f5 g2 e7 f8 h1 h5 f6 f7 h2 g7 h3 f1 g1 e2 e1 h4 h6";

function play(moves: string): ReversiState[] {
  let state = started;
  const states = [state];
  for (const square of moves.split(" ")) {
    if (state.turn === null) throw new Error("棋譜が終局を過ぎている");
    const action = {
      type: "place" as const,
      x: square.charCodeAt(0) - 97,
      y: Number(square[1]) - 1,
    };
    const decision = reversi.decide(state, state.turn, action, { now: 0, random: () => 0 });
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(reversi.apply, state);
    states.push(state);
  }
  return states;
}

function checkReplay(moves: string, ending: readonly number[] = []) {
  const replay = play(moves);
  // 6 手読みの中盤は避け、4 手読みの中盤と終局を確かめる。
  const states = [...replay.slice(0, 31), ...ending.map((step) => replay[step]!), replay.at(-1)!];
  const points = Array.from(assessReversiSequence(states, 0), (point) => point!);
  for (const { score } of points) expect(Math.abs(score)).toBeLessThanOrEqual(ADVANTAGE_RANGE);

  // この 2 局では、中盤の隣り合う点の差は最大約 4 石。
  for (let i = 1; i <= 30; i++) {
    expect(Math.abs(points[i]!.score - points[i - 1]!.score)).toBeLessThanOrEqual(5);
  }
  const state = states[30]!;
  const point = points[30]!;
  expect(point.exact).toBe(false);
  expect(assessReversi(state)).toEqual(point);
  expect(assessReversi({ ...state, black: 1 })).toEqual({ ...point, score: -point.score });
  return { points, finalScore: result(replay.at(-1)!) };
}

test("固定の棋譜 1 で中盤の点の範囲と終局の結果を確かめる", () => {
  const { points, finalScore } = checkReplay(replays[0]!);
  expect(points.at(-1)).toEqual({ score: finalScore, exact: true });
});

// 終盤を読み切るので、CI でほかのパッケージと CPU を取り合うと既定の 5 秒を超えうる（ADR 0054）。
test(
  "固定の棋譜 2 で読み切りへの切り替えも確かめる",
  { timeout: 15_000 },
  () => {
    const { points, finalScore } = checkReplay(replays[1]!, [44, 45, 46]);
    expect(points.at(-1)).toEqual({ score: finalScore, exact: true });
    const transition = points.findIndex(({ exact }) => exact);
    expect(transition).toBeGreaterThan(0);
    expect(transition).toBeLessThan(points.length - 1);
    expect(points.slice(transition).every(({ exact }) => exact)).toBe(true);
    expect(Math.abs(points[transition]!.score - points[transition - 1]!.score)).toBeLessThanOrEqual(
      8,
    );
  },
  15_000,
);

test("自動パス前後で中盤の同じ盤には同じ点を出す", () => {
  const states = play(withPass);
  const after = states.at(-1)!;
  const previous = states.at(-2)!;
  const before = reversi.apply(previous, {
    type: "placed",
    at: 0,
    seat: previous.turn!,
    ...after.lastMove!,
  });
  expect(before.turn).not.toBe(after.turn);
  expect(after.passes).toBe(1);
  const point = assessReversi(after);
  expect(point?.exact).toBe(false);
  expect(assessReversi(before)).toEqual(point);
});

test("読み切りの点をすぐ返し、直前の印を引き継いで再開できる", () => {
  const states = play(replays[0]!).slice(-3);
  const next = states[1]!;
  let readNext = false;
  Object.defineProperty(states, 1, {
    get() {
      readNext = true;
      return next;
    },
  });
  const sequence = assessReversiSequence(states, 0);
  const first = sequence.next();
  expect(first.value?.exact).toBe(true);
  expect(readNext).toBe(false);
  const rest = Array.from(sequence);
  expect(rest.every((point) => point?.exact)).toBe(true);
  expect(Array.from(assessReversiSequence(states, 1, first.value?.exact === true))).toEqual(rest);
});
