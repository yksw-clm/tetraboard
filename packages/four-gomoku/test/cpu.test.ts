import { seededRandom } from "@tetraboard/game-core";
import { SIZE, type Cell } from "@tetraboard/gomoku";
import { expect, test, vi } from "vitest";
import { readSearchProgress, settings } from "../src/cpu/choose.ts";
import { Position, square } from "../src/cpu/position.ts";
import {
  colors,
  fourGomoku as game,
  legalMoves,
  type FourGomokuAction,
  type FourGomokuState,
} from "../src/index.ts";
import * as work from "../src/work.ts";

const cpu = game.cpu!;
const { readWork } = work;
const levels = [1, 2, 3] as const;
const modes = ["singles", "doubles"] as const;
const context = { now: 0, random: seededRandom(17) };
const place = (x: number, y: number): FourGomokuAction => ({ type: "place", x, y });

const initial = (mode: FourGomokuState["mode"]) =>
  game.initialState({ ...game.defaultSettings, mode }, 4);
const started = (mode: FourGomokuState["mode"] = "singles") =>
  game.apply(initial(mode), { type: "started", at: 0, colors });

function play(state: FourGomokuState, action: FourGomokuAction) {
  const decision = game.decide(state, state.turn!, action, context);
  if (!decision.ok) throw new Error(decision.reason);
  return decision.events.reduce(game.apply, state);
}

function withStones(state: FourGomokuState, stones: readonly (readonly [number, number, Cell])[]) {
  const board = [...state.board];
  for (const [x, y, seat] of stones) board[y * SIZE + x] = seat;
  return { ...state, board };
}

function nearlyFull(state: FourGomokuState) {
  const board = state.board.map((_, index) => {
    const color = ((index % SIZE) + 2 * Math.floor(index / SIZE)) % 4;
    return state.mode === "singles" ? color : color < 2 ? 0 : 1;
  });
  return { ...state, board: [...board.slice(0, -1), null] };
}

const midgame = () =>
  withStones(started(), [
    [3, 3, 0],
    [3, 9, 1],
    [3, 12, 2],
    [11, 3, 3],
    [7, 7, 0],
    [11, 12, 1],
    [8, 8, 2],
    [9, 9, 3],
    [5, 7, 0],
    [6, 7, 1],
    [6, 5, 2],
    [8, 5, 3],
  ]);

test("レベルは 1〜3。同じ種では同じ手を選び、Lv1 は種で手が変わる", () => {
  expect(cpu.levels).toEqual(levels);
  const state = play(started(), place(7, 7));
  for (const level of levels) {
    expect(cpu.choose(state, 1, level, seededRandom(8))).toEqual(
      cpu.choose(state, 1, level, seededRandom(8)),
    );
  }
  const moves = Array.from({ length: 12 }, (_, seed) =>
    cpu.choose(state, 1, 1, seededRandom(seed)),
  );
  expect(new Set(moves.map((move) => JSON.stringify(move))).size).toBeGreaterThan(1);
});

test.each(levels)("Lv%i は手番を守り、天元と唯一の合法手を返す", (level) => {
  const random = seededRandom(1);
  const start = started();
  const last = nearlyFull(start);
  expect(cpu.choose(initial("singles"), 0, level, random)).toBeNull();
  expect(cpu.choose(start, 1, level, random)).toBeNull();
  expect(cpu.choose(start, 0, level, random)).toEqual(place(7, 7));
  expect(cpu.choose(last, 0, level, random)).toEqual(place(14, 14));
  expect(cpu.choose(play(last, place(14, 14)), 0, level, random)).toBeNull();
});

test.each(modes)("%s ではすべてのレベルが即五連を選ぶ", (mode) => {
  const state = withStones(started(mode), [
    [2, 7, 3],
    [3, 7, 0],
    [4, 7, mode === "singles" ? 0 : 2],
    [5, 7, 0],
    [6, 7, mode === "singles" ? 0 : 2],
  ]);
  for (const level of levels)
    expect(cpu.choose(state, 0, level, seededRandom(2))).toEqual(place(7, 7));
});

test.each(modes)("%s では各レベルが次の席の五連を止める", (mode) => {
  const state = withStones(started(mode), [
    [2, 7, 0],
    [3, 7, 1],
    [4, 7, mode === "singles" ? 1 : 3],
    [5, 7, 1],
    [6, 7, 1],
    [3, 5, 0],
    [4, 5, 0],
    [5, 5, 0],
  ]);
  for (const level of levels)
    for (const seed of [1, 3, 8, 19])
      expect(cpu.choose(state, 0, level, seededRandom(seed))).toEqual(place(7, 7));
  const random = vi.fn<() => number>(() => 0);
  expect(cpu.choose(state, 0, 1, random)).toEqual(place(7, 7));
  expect(random).not.toHaveBeenCalled();
});

test.each(modes)("%s では Lv1 と Lv3 が次の席の活三を止め、Lv1 は見落とすこともある", (mode) => {
  const state = withStones(started(mode), [
    [5, 7, 1],
    [6, 7, 1],
    [7, 7, 1],
    [7, 4, 0],
  ]);
  const blocks = [place(4, 7), place(8, 7)];
  for (const level of [1, 3] as const)
    expect(blocks).toContainEqual(cpu.choose(state, 0, level, seededRandom(4)));
  const random = vi.fn<() => number>(() => 0.99).mockReturnValueOnce(0);
  const missed = cpu.choose(state, 0, 1, random);
  expect(missed).not.toBeNull();
  expect(blocks).not.toContainEqual(missed);
});

test("シングルスの Lv2 は自分の形を伸ばす手より次席の活三を止める手を選ぶ", () => {
  const state = withStones(started(), [
    [4, 4, 0],
    [5, 3, 0],
    [6, 4, 0],
    [6, 6, 0],
    [8, 5, 0],
    [5, 7, 1],
    [6, 7, 1],
    [7, 7, 1],
  ]);
  expect([place(4, 7), place(8, 7)]).toContainEqual(cpu.choose(state, 0, 2, () => 0));
});

test("ダブルスの Lv3 は四三で味方の次の手につなぐ", () => {
  const state = withStones(started("doubles"), [
    [3, 7, 1],
    [4, 7, 0],
    [5, 7, 2],
    [6, 7, 0],
    [7, 5, 2],
    [7, 6, 0],
  ]);
  expect(cpu.choose(state, 0, 3, seededRandom(4))).toEqual(place(7, 7));
});

test("脱落のある局面で Lv2 と Lv3 が合法手を返す", () => {
  for (const level of [2, 3] as const) {
    let state = game.forfeit(midgame(), 1, "left", context).reduce(game.apply, midgame());
    for (let ply = 0; ply < 6 && state.turn !== null; ply++) {
      const action = cpu.choose(state, state.turn, level, context.random);
      expect(action).not.toBeNull();
      state = play(state, action!);
    }
    expect(state.eliminated).toEqual([{ seat: 1, reason: "left" }]);
  }
});

test.each(modes)("%s では Lv1 が合法手で終局まで打てる", (mode) => {
  const random = seededRandom(19);
  let state = started(mode);
  while (state.turn !== null) {
    const action = cpu.choose(state, state.turn, 1, random);
    expect(action).not.toBeNull();
    state = play(state, action!);
  }
  expect(game.outcome(state)).not.toBeNull();
});

function preview(state: FourGomokuState, index: number) {
  const position = new Position({ ...state, colors: state.colors!, turn: state.turn! });
  const originalScores = [...position.scores];
  const originalWins = position.winningCells.map((cells) => [...cells]);
  const before = position.play(index);
  const next = play(state, { type: "place", ...square(index) });
  expect([...position.board]).toEqual(next.board.map((seat) => seat ?? -1));
  expect(position.state.turn).toBe(next.turn);
  expect(position.state.reason).toBe(next.end?.reason ?? null);
  expect(position.state.ranks).toEqual(
    colors.map((_, seat) => next.standings.find((entry) => entry.seat === seat)?.rank ?? 0),
  );
  const winner =
    next.end?.reason === "five"
      ? game.outcome(next)?.placements.find(({ rank }) => rank === 1)?.team
      : null;
  expect(position.state.winner).toBe(winner);
  position.undo(index, before);
  expect([...position.board]).toEqual(state.board.map((seat) => seat ?? -1));
  expect([...position.scores]).toEqual(originalScores);
  expect(position.winningCells.map((cells) => [...cells])).toEqual(originalWins);
  expect(position.state).toBe(before);
  return next;
}

test.each(modes)("%s の乱数対局と終局で探索の着手が decide/apply に一致する", (mode) => {
  const random = seededRandom(27);
  let state = game.setup(initial(mode), { now: 0, random }).reduce(game.apply, initial(mode));
  for (let ply = 0; ply < 15; ply++) {
    if (ply === 4 && mode === "singles") {
      const leaving = (state.turn! + 1) % 4;
      state = game.forfeit(state, leaving, "left", context).reduce(game.apply, state);
    }
    const moves = legalMoves(state);
    const { x, y } = moves[Math.floor(random() * moves.length)]!;
    state = preview(state, y * SIZE + x);
  }
  expect(state.moveCount).toBe(15);
  preview(nearlyFull(started(mode)), SIZE * SIZE - 1);
  let five: FourGomokuState = withStones(started(mode), [
    [3, 7, 0],
    [4, 7, 0],
    [5, 7, 0],
    [6, 7, 0],
  ]);
  if (mode === "singles") {
    preview(five, 7 * SIZE + 7);
    for (const leaving of [1, 3])
      five = game.forfeit(five, leaving, "left", context).reduce(game.apply, five);
  }
  preview(five, 7 * SIZE + 7);
});

test("初期局面と候補の多い中盤の仕事が一定で、上限を超えない", () => {
  // 値が変わったら CI の外で Node と Chromium の所要時間を再計測する。
  const expected = [13_635, 145_193, 1_205_744];

  for (const level of levels) {
    cpu.choose(started(), 0, level, seededRandom(3));
    expect(readWork()).toBe(450);
    cpu.choose(midgame(), 0, level, seededRandom(3));
    expect(readWork()).toBeLessThanOrEqual(settings[level].work);
    expect(readWork()).toBe(expected[level - 1]);
    expect(readSearchProgress().depth).toBe(level === 3 ? 4 : level);
    expect(readSearchProgress().depth).toBeGreaterThan(0);
  }
});

test("Lv3 は予算を使い切った層を捨て、読み切った層の評価を使う", () => {
  const state = midgame();
  const setLimit = work.setWorkLimit;
  const spy = vi.spyOn(work, "setWorkLimit");
  try {
    const actions = [410_000, 510_000].map((limit) => {
      spy.mockImplementationOnce(() => setLimit(limit));
      const action = cpu.choose(state, 0, 3, seededRandom(3));
      expect(action).not.toBeNull();
      expect(readSearchProgress().depth).toBe(2);
      expect(readWork()).toBeGreaterThan(limit - 50);
      expect(readWork()).toBeLessThanOrEqual(limit);
      return action;
    });
    expect(actions[0]).toEqual(actions[1]);
  } finally {
    spy.mockRestore();
  }
});
