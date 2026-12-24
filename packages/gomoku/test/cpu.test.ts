import { seededRandom } from "@tetraboard/game-core";
import { expect, test, vi } from "vitest";
import { readSearchProgress, settings } from "../src/cpu/choose.ts";
import { CELL_COUNT, Position, squares } from "../src/cpu/position.ts";
import { forbiddenReasons, gomoku, legalMoves, SIZE, winningLines } from "../src/index.ts";
import { readWork } from "../src/work.ts";
import {
  board,
  center,
  cross,
  move,
  overline,
  place,
  started,
  twoFours,
  withBoard,
} from "./helpers.ts";

const cpu = gomoku.cpu!;
const levels = [1, 2, 3] as const;
const first = () => 0;
const midgame = (forbiddenRules = true) =>
  withBoard(
    board(
      [
        [3, 3],
        [7, 7],
        [6, 5],
        [11, 12],
        [11, 3],
        [4, 9],
      ],
      [
        [3, 9],
        [3, 12],
        [8, 8],
        [9, 9],
        [6, 7],
        [8, 5],
      ],
    ),
    0,
    forbiddenRules,
  );

test("Lv1 と Lv2 は同じ種では同じ手を選び、Lv1 は種で手が変わる", () => {
  expect(cpu.levels).toEqual(levels);
  const state = move(started(), center);
  for (const level of [1, 2] as const) {
    expect(cpu.choose(state, 1, level, seededRandom(8))).toEqual(
      cpu.choose(state, 1, level, seededRandom(8)),
    );
  }
  const choices = new Set(
    Array.from({ length: 12 }, (_, seed) =>
      JSON.stringify(cpu.choose(state, 1, 1, seededRandom(seed))),
    ),
  );
  expect(choices.size).toBeGreaterThan(1);
});

test("Lv3 は候補が少ない局面でも深く読み、同じ種なら同じ手を選ぶ", () => {
  // 五連のない盤に空きを 4 点だけ残す。即勝ちや唯一の合法手で返らず、反復深化を通す。
  const cells: (0 | 1 | null)[] = Array.from({ length: CELL_COUNT }, (_, index) =>
    ((index % SIZE) + 2 * Math.floor(index / SIZE)) % 4 < 2 ? 0 : 1,
  );
  for (const index of [96, 98, 126, 128]) cells[index] = null;
  const state = withBoard(cells, 1);
  const chooseWithSeed = () => cpu.choose(state, 1, 3, seededRandom(8));
  const action = chooseWithSeed();
  expect(legalMoves(state)).toContainEqual({ x: action!.x, y: action!.y });
  expect(readSearchProgress()).toEqual({ depth: 4, shortcut: null });
  expect(chooseWithSeed()).toEqual(action);
});

test.each(levels)(
  "Lv%i は唯一の合法手と天元を返し、開始前・終局後・手番外・合法手なしは null",
  (level) => {
    const start = started();
    const cells = start.board.map(
      (_, index) =>
        (((index % SIZE) + 2 * Math.floor(index / SIZE)) % 4 < 2 ? 0 : 1) as number | null,
    );
    cells[0] = null;
    const last = withBoard(cells);
    const blocked = withBoard(cells.map((cell) => (cell === null ? null : 0)));
    expect(cpu.choose(gomoku.initialState(gomoku.defaultSettings, 2), 0, level, first)).toBeNull();
    expect(cpu.choose(start, 1, level, first)).toBeNull();
    expect(cpu.choose(start, 0, level, first)).toEqual(place(center));
    expect(cpu.choose(last, 0, level, first)).toEqual(place({ x: 0, y: 0 }));
    expect(cpu.choose(move(last, { x: 0, y: 0 }), 0, level, first)).toBeNull();
    expect(cpu.choose(blocked, 0, level, first)).toBeNull();
  },
);

test.each([0, 1])("全レベルで席 %i の即五連を選ぶ", (black) => {
  const state = {
    ...withBoard(
      board(
        [
          [3, 7],
          [4, 7],
          [5, 7],
          [6, 7],
        ],
        [[2, 7]],
        black,
      ),
      black,
    ),
    black,
  };
  for (const level of levels) expect(cpu.choose(state, black, level, first)).toEqual(place(center));
});

test("各レベルは四を止める", () => {
  const state = withBoard(
    board(
      [
        [2, 7],
        [3, 5],
        [4, 5],
        [5, 5],
      ],
      [
        [3, 7],
        [4, 7],
        [5, 7],
        [6, 7],
      ],
    ),
  );
  for (const level of [1, 2] as const)
    for (const seed of [1, 3, 8, 19])
      expect(cpu.choose(state, 0, level, seededRandom(seed))).toEqual(place(center));
  // Lv3 は乱数を使わずに四を止めるので、種を替えて探索を繰り返す必要はない。
  const lv3Random = vi.fn<() => number>(seededRandom(8));
  expect(cpu.choose(state, 0, 3, lv3Random)).toEqual(place(center));
  expect(lv3Random).not.toHaveBeenCalled();
  const random = vi.fn<() => number>(first);
  expect(cpu.choose(state, 0, 1, random)).toEqual(place(center));
  expect(random).not.toHaveBeenCalled();
});

test("Lv1 と Lv3 は活三を止め、Lv1 は見落とすこともある", () => {
  const state = withBoard(
    board(
      [
        [5, 3],
        [6, 3],
        [5, 4],
      ],
      [
        [5, 7],
        [6, 7],
        [7, 7],
      ],
    ),
  );
  const blocks = [place({ x: 4, y: 7 }), place({ x: 8, y: 7 })];
  for (const level of [1, 3] as const)
    expect(blocks).toContainEqual(cpu.choose(state, 0, level, seededRandom(4)));
  // 活三の守りを外すと、自分の形を伸ばす手も評価に残る。
  const missed = cpu.choose(state, 0, 1, first);
  expect(missed).not.toBeNull();
  expect(blocks).not.toContainEqual(missed);
});

test("Lv2 は自分の形を伸ばす手より相手の活三を止める手を選ぶ", () => {
  const state = withBoard(
    board(
      [
        [3, 12],
        [4, 12],
        [7, 12],
        [8, 12],
      ],
      [
        [5, 5],
        [5, 7],
        [6, 7],
        [7, 7],
        [9, 9],
      ],
    ),
  );
  expect([place({ x: 4, y: 7 }), place({ x: 8, y: 7 })]).toContainEqual(
    cpu.choose(state, 0, 2, first),
  );
});

test("Lv3 は四三を作る", () => {
  const state = withBoard(
    board(
      [
        [4, 7],
        [5, 7],
        [6, 7],
        [7, 5],
        [7, 6],
      ],
      [[3, 7]],
    ),
  );
  expect(cpu.choose(state, 0, 3, first)).toEqual(place(center));
});

test.each([
  { reason: "double_three", stones: cross },
  { reason: "double_four", stones: twoFours },
  { reason: "overline", stones: overline },
])("黒の CPU は $reason の点を返さない", ({ reason, stones }) => {
  // 白に盤端の四を置き、深い読みで調べる安全な応手を 1 点に絞る。
  const state = withBoard(
    board(stones, [
      [2, 7],
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]),
  );
  expect(forbiddenReasons(state.board, center, 0)).toContain(reason);
  expect(new Position(state).moves(0)).not.toContain(center.y * SIZE + center.x);
  for (const level of levels) {
    const action = cpu.choose(state, 0, level, first)!;
    expect(action).not.toEqual(place(center));
    expect(legalMoves(state)).toContainEqual({ x: action.x, y: action.y });
  }
});

// Lv3 が読むので、CI でほかのパッケージと CPU を取り合うと既定の 5 秒に近づく（ADR 0054）。
test("白は黒が禁手で止められない四を作る", { timeout: 15_000 }, () => {
  const state = withBoard(
    board(
      [
        [3, 7],
        [8, 6],
        [8, 8],
        [7, 6],
        [9, 8],
      ],
      [
        [4, 7],
        [5, 7],
        [6, 7],
      ],
    ),
    1,
  );
  const action = cpu.choose(state, 1, 3, first);
  expect(action).toEqual(place(center));
  const next = move(state, action!);
  expect(forbiddenReasons(next.board, { x: 8, y: 7 }, 0)).toContain("double_three");
});

test("長連は黒の完成点に数えず、同時の五連は勝ちを優先する", () => {
  const index = center.y * SIZE + center.x;
  const long = withBoard(board(overline, [[2, 7]]));
  expect(new Position(long).wins(index, 0)).toBe(false);
  expect(new Position({ ...long, forbiddenRules: false }).wins(index, 0)).toBe(true);
  expect(new Position(withBoard(board([], overline), 1)).wins(index, 1)).toBe(true);
  const both = withBoard(
    board(
      [...overline, [7, 3], [7, 4], [7, 5], [7, 6]],
      [
        [7, 2],
        [2, 7],
      ],
    ),
  );
  expect(new Position(both).wins(index, 0)).toBe(true);
  expect(cpu.choose(both, 0, 3, first)).toEqual(place(center));
});

test("白の着手で黒の合法手がなくなれば blocked で終わる", () => {
  const cells = Array<number | null>(CELL_COUNT).fill(0);
  cells[112] = cells[224] = null;
  const state = withBoard(cells, 1);
  const action = cpu.choose(state, 1, 3, first)!;
  const next = move(state, action);
  expect(next.end).toEqual({ reason: "no_legal_moves", loser: 0 });
  expect(new Position(next).hasLegalMove(0)).toBe(false);
});

test.each([true, false])("Lv1 は禁手 %s の対局を合法手で終える", (rules) => {
  const random = seededRandom(19);
  let state = started(1, { ...gomoku.defaultSettings, forbiddenRules: rules });
  while (state.turn !== null) state = move(state, cpu.choose(state, state.turn, 1, random)!);
  expect(gomoku.outcome(state)).not.toBeNull();
});

test.each([true, false])(
  "禁手 %s の乱数局で探索の着手と取り消しが decide/apply に一致する",
  (rules) => {
    const random = seededRandom(27);
    let state = started(1, { ...gomoku.defaultSettings, forbiddenRules: rules });
    const position = new Position(state, true);
    for (let ply = 0; ply < 28 && state.turn !== null; ply++) {
      const seat = state.turn;
      const choices = legalMoves(state);
      const square = choices[Math.floor(random() * choices.length)]!;
      const index = SIZE * square.y + square.x;
      const next = move(state, square);
      const snapshot = [
        position.hash,
        position.checkHash,
        position.score,
        position.empty,
        ...position.winningCounts,
      ];
      expect(position.play(index, seat)).toBe(next.end?.reason === "five");
      expect(position.board).toEqual(next.board);
      const rebuilt = new Position(next, true);
      expect(position.score).toBe(rebuilt.score);
      expect(position.hash).toBe(rebuilt.hash);
      expect(position.checkHash).toBe(rebuilt.checkHash);
      expect(position.winningCells).toEqual(rebuilt.winningCells);
      position.undo(index, seat);
      expect(position.board).toEqual(state.board);
      expect([
        position.hash,
        position.checkHash,
        position.score,
        position.empty,
        ...position.winningCounts,
      ]).toEqual(snapshot);
      position.play(index, seat);
      state = next;
    }
  },
);

test("禁手の絞り込みと黒の完成点をランダムな盤で規則と照合する", () => {
  const random = seededRandom(54);
  let forbidden = 0;
  for (let sample = 0; sample < 20; sample++) {
    const black = sample % 2;
    const cells = squares.map(() => {
      const value = random();
      return value < 0.12 + 0.016 * sample ? black : value < 0.58 ? null : 1 - black;
    });
    const position = new Position({ board: cells, forbiddenRules: true, black });
    for (const [index, square] of squares.entries()) {
      if (cells[index] !== null) continue;
      const rejection = forbiddenReasons(cells, square, black).length > 0;
      if (rejection) forbidden++;
      if (rejection && !position.possiblyForbidden(index, black))
        throw new Error(JSON.stringify({ sample, square }));
      if (position.legal(index, black) === rejection)
        throw new Error(JSON.stringify({ sample, square }));
      const wins = winningLines(cells, square, (cell) => cell === black, true).length > 0;
      if (position.wins(index, black) !== wins) throw new Error(JSON.stringify({ sample, square }));
    }
  }
  expect(forbidden).toBeGreaterThan(20);
});

test("初期局面と候補の多い中盤の仕事の量を固定する", () => {
  for (const level of levels) {
    cpu.choose(started(), 0, level, first);
    expect(readWork()).toBe(450);
  }
  const state = midgame();
  expect(new Position(state).moves(0).length).toBeGreaterThan(100);
  const samples = levels.map((level) => {
    const action = cpu.choose(state, 0, level, first);
    expect(legalMoves(state)).toContainEqual({ x: action!.x, y: action!.y });
    expect(readWork()).toBeLessThanOrEqual(settings[level].work);
    return [readWork(), readSearchProgress().depth];
  });
  expect(samples).toEqual([
    [15540, 1],
    [311501, 4],
    [9000000, 5],
  ]);
});

// 禁手の有無で読みの中身が変わるため、禁手なしでも反復深化を通す（ADR 0054）。
test.each([2, 3] as const)("禁手なしの中盤でも、Lv%i は深く読んで合法手を選ぶ", (level) => {
  const state = midgame(false);
  const action = cpu.choose(state, 0, level, first);
  expect(legalMoves(state)).toContainEqual({ x: action!.x, y: action!.y });
  expect(readSearchProgress().depth).toBeGreaterThanOrEqual(level === 2 ? settings[2].depth : 3);
  expect(readWork()).toBeLessThanOrEqual(settings[level].work);
});
