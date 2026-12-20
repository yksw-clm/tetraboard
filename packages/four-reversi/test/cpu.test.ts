import { seededRandom } from "@tetraboard/game-core";
import { describe, expect, test, vi } from "vitest";
import { readSearchProgress } from "../src/cpu/choose.ts";
import { advance, fromView } from "../src/cpu/position.ts";
import { fourReversi } from "../src/index.ts";
import * as work from "../src/work.ts";
import { applyAll, board, lastEmpty, place, spectator, started, withBoard } from "./helpers.ts";

const { readWork } = work;
const cpu = fourReversi.cpu!;
const levels = [1, 2, 3] as const;
const modes = ["singles", "doubles"] as const;

test("CPU のレベルは 1〜3。同じ種では同じ手を選び、Lv1 は種で手が変わる", () => {
  const view = fourReversi.view(started(), spectator);
  expect(cpu.levels).toEqual(levels);
  for (const level of levels) {
    expect(cpu.choose(view, 0, level, seededRandom(23))).toEqual(
      cpu.choose(view, 0, level, seededRandom(23)),
    );
  }
  const choices = new Set(
    Array.from({ length: 16 }, (_, seed) =>
      JSON.stringify(cpu.choose(view, 0, 1, seededRandom(seed))),
    ),
  );
  expect(choices.size).toBeGreaterThan(1);
});

test.each(levels)("Lv%i は手番の状態を守り、唯一の合法手を返す", (level) => {
  const state = withBoard(lastEmpty([22, 17, 14, 10]));
  const random = seededRandom(7);
  const view = fourReversi.view(state, spectator);
  const decision = fourReversi.decide(state, 0, place(7, 7), { now: 0, random });
  if (!decision.ok) throw new Error(decision.reason);
  const finished = applyAll(state, decision.events);
  const initial = fourReversi.initialState(fourReversi.defaultSettings, 4);
  expect(cpu.choose(fourReversi.view(initial, spectator), 0, level, random)).toBeNull();
  expect(cpu.choose(view, 1, level, random)).toBeNull();
  expect(cpu.choose(fourReversi.view(finished, spectator), 0, level, random)).toBeNull();
  expect(view.legalMoves).toEqual([{ x: 7, y: 7 }]);
  expect(cpu.choose(view, 0, level, random)).toEqual(place(7, 7));
  expect(readWork()).toBe(0);
});

describe.each(modes)("%s", (mode) => {
  const settings = { ...fourReversi.defaultSettings, mode };

  // 終局まで打つのは軽い Lv1 と Lv2 だけにする。Lv3 の合法手は決めた局面のテストで確かめ、
  // Lv3 の対局は CI の外の `bench match` で回す（ADR 0054）。
  test.each([1, 2] as const)("Lv%i は合法手で終局まで打てる", { timeout: 15_000 }, (level) => {
    const random = seededRandom(942 + level);
    const context = { now: 0, random };
    let state = started(settings);
    while (state.turn !== null) {
      const seat = state.turn;
      if (mode === "singles" && state.moveCount === 12 && state.eliminated.length === 0) {
        state = applyAll(state, fourReversi.forfeit(state, seat, "left", context));
        continue;
      }
      const view = fourReversi.view(state, spectator);
      const action = cpu.choose(view, seat, level, random);
      expect(action).not.toBeNull();
      expect(view.legalMoves).toContainEqual({ x: action!.x, y: action!.y });
      const decision = fourReversi.decide(state, seat, action!, context);
      if (!decision.ok) throw new Error(decision.reason);
      state = applyAll(state, decision.events);
    }
    expect(state.eliminated).toHaveLength(mode === "singles" ? 1 : 0);
    expect(fourReversi.outcome(state)).not.toBeNull();
  });

  test("複数の合法手から即勝ちを選ぶ", () => {
    const state = withBoard(
      board([
        "KKWWKWKK",
        "WKWWBKWK",
        "BBBBWWBK",
        "KKKKKKBW",
        "RKK.RKKW",
        ".KRKKKKK",
        "KKBKKKKB",
        "KBKKBWBW",
      ]),
      0,
      settings,
    );
    const view = fourReversi.view(state, spectator);
    expect(view.legalMoves).toEqual([
      { x: 3, y: 4 },
      { x: 0, y: 5 },
    ]);
    const context = { now: 0, random: seededRandom(19) };
    const continuation = fourReversi.decide(state, 0, place(0, 5), context);
    if (!continuation.ok) throw new Error(continuation.reason);
    expect(applyAll(state, continuation.events).end).toBeNull();
    for (const level of levels) {
      const action = cpu.choose(view, 0, level, context.random);
      expect(action).toEqual(place(3, 4));
      const win = fourReversi.decide(state, 0, action!, context);
      if (!win.ok) throw new Error(win.reason);
      const result = fourReversi.outcome(applyAll(state, win.events));
      expect(result?.detail.reason).toBe("all_passed");
      expect(result?.placements.filter(({ rank }) => rank === 1).map(({ seat }) => seat)).toEqual(
        mode === "singles" ? [0] : [0, 2],
      );
    }
  });

  test.each([1, 2, 3])("試行 %i の全候補で CPU の遷移が対局と一致する", (seed) => {
    const random = seededRandom(seed);
    const context = { now: 0, random };
    const initial = fourReversi.initialState(settings, 4);
    let state = applyAll(initial, fourReversi.setup(initial, context));
    while (state.turn !== null) {
      const seat = state.turn;
      if (seed === 2 && state.moveCount === 12 && state.eliminated.length === 0) {
        state = applyAll(state, fourReversi.forfeit(state, seat, "left", context));
        continue;
      }
      const view = fourReversi.view(state, spectator);
      const position = fromView(view)!;
      const after = view.legalMoves.map((move) => {
        const decision = fourReversi.decide(state, seat, { type: "place", ...move }, context);
        if (!decision.ok) throw new Error(decision.reason);
        const played = applyAll(state, decision.events);
        const preview = advance(position, move);
        expect(preview.board).toEqual(played.board);
        expect(preview.turn).toBe(played.turn);
        expect(preview.reason).toBe(played.end?.reason ?? null);
        expect(preview.passed).toEqual(played.passed);
        expect(preview.moves).toEqual(fourReversi.view(played, spectator).legalMoves);
        return played;
      });
      expect(after.length).toBeGreaterThan(0);
      state = after[Math.floor(random() * after.length)]!;
    }
    expect(state.eliminated).toHaveLength(seed === 2 ? 1 : 0);
    expect(state.end).not.toBeNull();
  });
});

test("初期局面と合法手の多い中盤で仕事を数え、次の深さで上限を超えない", () => {
  const middle = withBoard(
    board([
      "...W....",
      "K..WB..R",
      ".K.WBKRK",
      "W.KWKR..",
      ".WRKBRRR",
      "..WBBB..",
      "..BW....",
      "...W....",
    ]),
    2,
  );
  // 判定の変更で仕事が変わったら、CI の外で強さと時間を測り直す。
  for (const [state, expectedMoves, expectedWork] of [
    [started(), 5, [1155, 5241, 81_106]],
    [middle, 11, [1573, 18_253, 600_000]],
  ] as const) {
    const view = fourReversi.view(state, spectator);
    expect(view.legalMoves).toHaveLength(expectedMoves);
    for (const [index, level] of levels.entries()) {
      const action = cpu.choose(view, view.turn!, level, seededRandom(9));
      expect(view.legalMoves).toContainEqual({ x: action!.x, y: action!.y });
      expect(readWork()).toBe(expectedWork[index]);
      expect(readWork()).toBeLessThanOrEqual([Infinity, 40_000, 600_000][index]!);
      fourReversi.view(state, spectator);
      expect(readWork()).toBe(expectedWork[index]);
    }
  }
});

// Lv3 だけが通る読み（ダブルスで味方を最大化する道、空き 8 以下の終盤の読み）を、ダブルスでも一度は通す（ADR 0054）。
test("ダブルスの初期局面と終盤で、Lv3 は味方の手番まで読み、合法手を選ぶ", () => {
  const doubles = { ...fourReversi.defaultSettings, mode: "doubles" as const };
  const endgame = withBoard(
    board([
      "KKKK.BW.",
      "KKK.KB..",
      "KKRRWBWW",
      "KKKWKBBW",
      "KKWBKBRW",
      "KWWWBBRW",
      ".RRRRBRW",
      "RRRW.B.W",
    ]),
    0,
    doubles,
  );
  for (const [state, endgameProgress] of [
    [started(doubles), "not_attempted"],
    [endgame, "complete"],
  ] as const) {
    const view = fourReversi.view(state, spectator);
    const action = cpu.choose(view, view.turn!, 3, seededRandom(9));
    expect(view.legalMoves).toContainEqual({ x: action!.x, y: action!.y });
    // 席は順に回るので、深さ 3 まで読めば味方（向かいの席）の手番を通る。
    expect(readSearchProgress().depth).toBeGreaterThanOrEqual(3);
    expect(readSearchProgress().endgame).toBe(endgameProgress);
    expect(readSearchProgress().shortcut).toBeNull();
    expect(readWork()).toBeLessThanOrEqual(600_000);
  }
});

test("Lv3 は終盤の読みを打ち切っても深さ 4 の結果を使う", () => {
  const view = fourReversi.view(
    withBoard(
      board([
        "KKKK.BW.",
        "KKK.KB..",
        "KKRRWBWW",
        "KKKWKBBW",
        "KKWBKBRW",
        "KWWWBBRW",
        ".RRRRBRW",
        "RRRW.B.W",
      ]),
    ),
    spectator,
  );
  const seed = 9;
  cpu.choose(view, 0, 3, seededRandom(seed));
  expect(readSearchProgress()).toEqual({ depth: 4, endgame: "complete", shortcut: null });

  const setLimit = work.setWorkLimit;
  const spy = vi.spyOn(work, "setWorkLimit").mockImplementationOnce(() => setLimit(35_000));
  try {
    const action = cpu.choose(view, 0, 3, seededRandom(seed));
    expect(action).not.toBeNull();
    expect(view.legalMoves).toContainEqual({ x: action!.x, y: action!.y });
    expect(readSearchProgress()).toEqual({ depth: 4, endgame: "incomplete", shortcut: null });
    expect(readWork()).toBeLessThanOrEqual(35_000);
  } finally {
    spy.mockRestore();
  }
});
