import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { countStones, legalMoves, placeStone, SIZE } from "../src/board.ts";
import {
  createPositionScratch,
  FastPosition,
  FastWork,
  fastWorkLimit,
} from "../src/cpu/fast/position.ts";
import { fourReversi, type FourReversiState } from "../src/index.ts";
import { activeSeats, seats } from "../src/turn.ts";
import { applyAll, colors, place, spectator } from "./helpers.ts";

const indexOf = ({ x, y }: { x: number; y: number }) => y * SIZE + x;

function compare(fast: FastPosition, state: FourReversiState) {
  expect(Array.from(fast.board, (owner) => (owner === -1 ? null : owner))).toEqual(state.board);
  expect(Array.from(fast.counts)).toEqual(countStones(state.board));
  expect(fast.empty).toBe(state.board.filter((cell) => cell === null).length);
  expect(fast.turn).toBe(state.turn);
  expect(fast.passedMask).toBe(state.passed.reduce((mask, seat) => mask | (1 << seat), 0));
  expect(fast.reason).toBe(state.end?.reason ?? null);
  const outcome = fourReversi.outcome(state);
  const terminalRanks = outcome
    ? seats.map((seat) => outcome.placements.find((entry) => entry.seat === seat)!.rank)
    : null;
  expect(fast.reason === null ? null : seats.map((seat) => fast.rank(seat))).toEqual(terminalRanks);
}

const cases = [
  { mode: "singles", level: 1, seed: 30, drops: [] },
  { mode: "singles", level: 3, seed: 99, drops: [] },
  { mode: "singles", level: 1, seed: 105, drops: [12] },
  { mode: "singles", level: 1, seed: 107, drops: [12, 24] },
  { mode: "doubles", level: 1, seed: 113, drops: [] },
] as const;

// 種 99 の Lv3 同士の着手。CI では規則を照合し、重い探索は繰り返さない。
const levelThreeMoves = [
  26, 11, 18, 52, 25, 53, 45, 20, 43, 37, 30, 17, 3, 33, 24, 42, 51, 12, 61, 4, 32, 10, 2, 50, 31,
  59, 8, 60, 38, 58, 57, 41, 5, 39, 23, 13, 49, 46, 21, 9, 47, 0, 56, 48, 1, 6, 40, 22, 14, 16, 55,
  15, 62, 54, 7, 63,
] as const;

test.each(cases)("$mode Lv$level 種 $seed の全合法手と連続着手が規則と一致する", (scenario) => {
  const { mode, level, seed, drops } = scenario;
  const context = { now: 0, random: seededRandom(seed) };
  const assigned = seed === 99 ? [colors[2], colors[0], colors[3], colors[1]] : colors;
  const waiting = fourReversi.initialState({ ...fourReversi.defaultSettings, mode }, 4);
  let state = fourReversi.apply(waiting, { type: "started", at: 0, colors: assigned });
  let first = state;
  let fast = FastPosition.fromView(fourReversi.view(state, spectator))!;
  const moves = new Uint8Array(64);
  let placed = 0;
  let prohibited = 0;
  let allPassed = 0;
  let nextDrop = 0;

  function advance(action: ReturnType<typeof place>) {
    const decision = fourReversi.decide(state, state.turn!, action, context);
    if (!decision.ok) throw new Error(decision.reason);
    return applyAll(state, decision.events);
  }

  function rewind() {
    while (placed > 0) {
      fast.undo();
      placed--;
    }
    compare(fast, first);
  }

  while (state.turn !== null) {
    const seat = state.turn;
    if (state.moveCount === (drops as readonly number[])[nextDrop]) {
      rewind();
      const leaving = activeSeats(state).find((other) => other !== seat)!;
      state = applyAll(state, fourReversi.forfeit(state, leaving, "left", context));
      first = state;
      fast = FastPosition.fromView(fourReversi.view(state, spectator))!;
      nextDrop++;
      continue;
    }

    const view = fourReversi.view(state, spectator);
    const single = FastPosition.fromView(view)!;
    const count = single.legalMoves(moves);
    expect(Array.from(moves.subarray(0, count))).toEqual(view.legalMoves.map(indexOf));
    expect(Array.from(moves.subarray(0, fast.legalMoves(moves)))).toEqual(
      view.legalMoves.map(indexOf),
    );
    for (const action of view.legalMoves) {
      const after = advance({ type: "place", ...action });
      const nextCount = single.play(indexOf(action), moves);
      compare(single, after);
      expect(Array.from(moves.subarray(0, nextCount))).toEqual(
        fourReversi.view(after, spectator).legalMoves.map(indexOf),
      );
      single.undo();
      if (after.end?.reason === "all_passed") allPassed++;
    }
    for (let square = 0; square < 64; square++) {
      if (state.board[square] !== null) continue;
      const result = placeStone(
        state.board,
        seat,
        place(square % 8, square >> 3),
        activeSeats(state),
      );
      if (!result.ok && result.reason === "eliminates_player") prohibited++;
    }
    for (const owner of activeSeats(state)) {
      fast.withTurn(owner);
      const movesForSeat = Array.from(moves.subarray(0, fast.legalMoves(moves)));
      fast.undoTurn();
      expect(movesForSeat).toEqual(legalMoves(state.board, owner, activeSeats(state)).map(indexOf));
    }
    const square = levelThreeMoves[state.moveCount]!;
    const action =
      level === 3
        ? place(square % SIZE, Math.floor(square / SIZE))
        : fourReversi.cpu!.choose(view, seat, level, context.random)!;
    fast.play(indexOf(action));
    placed++;
    state = advance(action);
    compare(fast, state);
  }
  expect(seed === 30 ? Math.min(prohibited, allPassed) : 1).toBeGreaterThan(0);
  expect(state.eliminated).toHaveLength(drops.length);
  rewind();
});

test("速い盤は型付き配列で持ち、手番を進める途中で仕事が尽きても元の盤に戻る", () => {
  const state = fourReversi.apply(fourReversi.initialState(fourReversi.defaultSettings, 4), {
    type: "started",
    at: 0,
    colors,
  });
  const view = fourReversi.view(state, spectator);
  const work = new FastWork(3);
  const fast = FastPosition.fromView(view, work)!;
  expect(Object.values(createPositionScratch()).every((field) => ArrayBuffer.isView(field))).toBe(
    true,
  );
  expect(fast.board).toBeInstanceOf(Int8Array);
  expect(fast.counts).toBeInstanceOf(Int16Array);
  expect(fast.active).toBeInstanceOf(Uint8Array);
  expect(fast.order).toBeInstanceOf(Uint8Array);
  let failure: unknown;
  try {
    fast.play(indexOf(view.legalMoves[0]!));
  } catch (error) {
    failure = error;
  }
  expect(failure).toBe(fastWorkLimit);
  expect(work.used).toBe(3);
  compare(fast, state);
});
