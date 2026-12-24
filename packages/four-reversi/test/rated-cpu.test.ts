import { seededRandom } from "@tetraboard/game-core";
import { expect, test, vi } from "vitest";
import { play } from "../bench/game.ts";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import {
  createDeepEvaluator,
  createDeepScratch,
  defaultDeepWeights,
} from "../src/cpu/fast/evaluate.ts";
import { FastPosition } from "../src/cpu/fast/position.ts";
import { createMctsScratch } from "../src/cpu/mcts.ts";
import { fourReversi, type FourReversiView } from "../src/index.ts";
import {
  chooseGuardedDeep,
  chooseGuardedMcts,
  chooseRatedCandidate,
  ratedCandidates,
} from "../src/rated-cpu/index.ts";
import { readWork } from "../src/work.ts";
import { applyAll, board, lastEmpty, moveEvents, place, spectator, withBoard } from "./helpers.ts";

const plies = [0, 25, 48] as const;
const positions: { view: FourReversiView; seat: number }[] = [];
for (const turn of play("singles", 99, () => 0)) {
  if (plies.some((ply) => ply === turn.view.moveCount)) positions.push(turn);
  if (turn.view.moveCount === plies.at(-1)) break;
}
const expected = {
  A: [
    [place(2, 3), 1155],
    [place(2, 1), 786],
  ],
  B: [
    [place(2, 3), 1155],
    [place(4, 0), 786],
  ],
  C: [
    [place(2, 3), 5241],
    [place(4, 0), 11_327],
  ],
  D: [
    [place(2, 3), 81_106],
    [place(4, 0), 166_744],
  ],
} as const;

test.each(Object.keys(expected) as (keyof typeof expected)[])(
  "候補 %s は初期局面・中盤・終盤で合法手を選び、種で手と仕事が決まる",
  (candidate) => {
    expect(positions.map(({ view }) => view.moveCount)).toEqual(plies);
    expect(positions[2]!.view.board.filter((cell) => cell === null)).toHaveLength(8);
    const choices = positions.map(({ view, seat }) => {
      const action = chooseRatedCandidate(view, seat, candidate, seededRandom(9));
      expect(action).not.toBeNull();
      expect(view.legalMoves).toContainEqual({ x: action!.x, y: action!.y });
      const work = readWork();
      expect(work).toBeLessThanOrEqual(ratedCandidates[candidate].work);
      expect(chooseRatedCandidate(view, seat, candidate, seededRandom(9))).toEqual(action);
      expect(readWork()).toBe(work);
      return [action, work];
    });
    expect(choices.slice(0, 2)).toEqual(expected[candidate]);
  },
);

test("候補 D は Lv3 と手・仕事・読みの進み方が同じ", () => {
  for (const { view, seat } of positions) {
    const action = chooseRatedCandidate(view, seat, "D", seededRandom(9));
    const work = readWork();
    const progress = readSearchProgress();
    expect(progress.endgame).toBe(view.moveCount === 48 ? "complete" : "not_attempted");
    expect(chooseCpuAction(view, seat, 3, seededRandom(9))).toEqual(action);
    expect(readWork()).toBe(work);
    expect(readSearchProgress()).toEqual(progress);
  }
});

test.each(Object.keys(ratedCandidates) as (keyof typeof ratedCandidates)[])(
  "候補 %s は手番外と終局後に null を返し、唯一の合法手を選ぶ",
  (candidate) => {
    const state = withBoard(lastEmpty([22, 17, 14, 10]));
    const view = fourReversi.view(state, spectator);
    const finished = applyAll(state, moveEvents(state, 7, 7));
    const random = seededRandom(7);
    expect(view.legalMoves).toEqual([{ x: 7, y: 7 }]);
    expect(chooseRatedCandidate(view, 1, candidate, random)).toBeNull();
    expect(
      chooseRatedCandidate(fourReversi.view(finished, spectator), 0, candidate, random),
    ).toBeNull();
    expect(chooseRatedCandidate(view, 0, candidate, random)).toEqual(place(7, 7));
  },
);

test.each(Object.keys(ratedCandidates) as (keyof typeof ratedCandidates)[])(
  "候補 %s は 1 手で単独 1 位が決まる手を選ぶ",
  (candidate) => {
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
    );
    const view = fourReversi.view(state, spectator);
    expect(view.legalMoves).toHaveLength(2);
    const action = chooseRatedCandidate(view, 0, candidate, seededRandom(19));
    expect(action).toEqual(place(3, 4));
    const outcome = fourReversi.outcome(applyAll(state, moveEvents(state, action!.x, action!.y)));
    expect(outcome?.placements.filter(({ rank }) => rank === 1).map(({ seat }) => seat)).toEqual([
      0,
    ]);
  },
);

const deepExpected = {
  E: {
    cap: 120_000,
    samples: [
      [place(3, 5), 119_977, 4],
      [place(5, 5), 119_999, 3],
    ],
  },
  F: {
    cap: 240_000,
    samples: [
      [place(3, 5), 239_964, 4],
      [place(2, 1), 239_983, 4],
    ],
  },
} as const;

test.each(["E", "F"] as const)("候補 %s の深い読みの手、仕事、深さを固定する", (name) => {
  const { cap, samples } = deepExpected[name];
  const config = { ...ratedCandidates[name], work: cap };
  const actual = positions.slice(0, 2).map(({ view, seat }) => {
    const choice = chooseGuardedDeep(view, seat, config, name, seededRandom(9));
    expect(choice.mismatch).toBe(false);
    expect(choice.work).toBeLessThanOrEqual(cap);
    expect(chooseGuardedDeep(view, seat, config, name, seededRandom(9))).toEqual(choice);
    return [choice.action, choice.work, choice.depth];
  });
  expect(actual).toEqual(samples);
});

const dropped = [...play("singles", 105, () => 0, 12)].find(({ view }) => view.moveCount === 18)!;
const paired = play("doubles", 105, () => 0).next();
if (paired.done) throw new Error("ダブルスの初期局面がありません");

const deepPositions = [
  { label: "初期局面", ...positions[0]! },
  { label: "中盤", ...positions[1]! },
  { label: "終盤", ...positions[2]! },
  { label: "脱落後", ...dropped },
  { label: "ダブルス", ...paired.value },
];

test.each(
  (["E", "F"] as const).flatMap((candidate) =>
    deepPositions.map((turn) => ({ candidate, ...turn })),
  ),
)("候補 $candidate は $label で合法手を返す", ({ candidate, view, seat }) => {
  const action = chooseRatedCandidate(view, seat, candidate, seededRandom(9));
  expect(view.legalMoves).toContainEqual({ x: action?.x, y: action?.y });
});

test("脱落後・ダブルスの局面を作り、ダブルスでは D と同じ手を返す", () => {
  expect(dropped.view.eliminated).toHaveLength(1);
  const { view, seat } = paired.value;
  expect(view.mode).toBe("doubles");
  for (const candidate of ["E", "F"] as const) {
    expect(chooseRatedCandidate(view, seat, candidate, seededRandom(9))).toEqual(
      chooseRatedCandidate(view, seat, "D", seededRandom(9)),
    );
  }
});

test("候補 P は終盤に幅を絞らずに読み切る", () => {
  const { view, seat } = positions[2]!;
  const choice = chooseGuardedDeep(view, seat, ratedCandidates.P, "P", seededRandom(9));
  expect(view.legalMoves).toContainEqual({ x: choice.action?.x, y: choice.action?.y });
  expect(choice.depth).toBe(4);
  expect(choice.endgame).toBe("complete");
  expect(choice.work).toBeLessThanOrEqual(ratedCandidates.P.work);
});

test("速い盤が返した非合法な候補を除き、候補が残らなければ D で指す", () => {
  const { view, seat } = positions[0]!;
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const moves = vi.spyOn(FastPosition.prototype, "legalMoves");
  try {
    const fallback = chooseRatedCandidate(view, seat, "D", seededRandom(9));
    moves.mockImplementationOnce((output) => {
      output[0] = 0;
      return 1;
    });
    expect(chooseRatedCandidate(view, seat, "E", seededRandom(9))).toEqual(fallback);
    const legal = view.legalMoves.find(({ x, y }) => x !== fallback?.x || y !== fallback.y)!;
    moves.mockImplementationOnce((output) => {
      output[0] = 0;
      output[1] = legal.y * 8 + legal.x;
      return 2;
    });
    expect(chooseRatedCandidate(view, seat, "E", seededRandom(9))).toEqual(place(legal.x, legal.y));
    expect(logged).toHaveBeenCalledTimes(2);
  } finally {
    moves.mockRestore();
    logged.mockRestore();
  }
});

test("深い読みの評価の重みと作業領域を固定する", () => {
  expect(defaultDeepWeights).toEqual({
    stoneEarly: 1,
    stoneMiddle: 3,
    stoneLate: 8,
    mobility: 6,
    corner: 60,
    edge: 15,
    xSquare: -30,
    cSquare: -10,
    frontier: -3,
    stable: 10,
    parity: 8,
    meanWeight: 0.5,
    maxWeight: 0.5,
    rankValues: [1, 0.3, -0.3, -1],
    stoneDifference: 10,
  });
  expect(createDeepScratch()).toEqual({
    scores: new Float64Array(4),
    stable: new Uint8Array(64),
  });
});

test("終局の評価は同率の順位点を平均し、2 位以下の順位も比べる", () => {
  const state = withBoard(lastEmpty([18, 21, 16, 8]));
  const finished = applyAll(state, moveEvents(state, 7, 7));
  const fast = FastPosition.fromView(fourReversi.view(finished, spectator))!;
  expect([0, 1, 2, 3].map((seat) => fast.rank(seat))).toEqual([1, 1, 3, 4]);
  expect([0, 1, 2, 3].map((seat) => createDeepEvaluator(seat, defaultDeepWeights)(fast))).toEqual([
    65_000, 65_000, -30_040, -100_120,
  ]);
});

const smallMcts = { ...ratedCandidates.M1, iterations: 32 };

test("候補 M1 は初期局面で手、試行数、仕事、ノードが種で決まる", () => {
  const { view, seat } = positions[0]!;
  const choice = chooseGuardedMcts(view, seat, smallMcts, "M1", seededRandom(9));
  expect(choice).toMatchObject({
    action: place(3, 5),
    iterations: 32,
    work: 55_628,
    nodes: 51,
    mismatch: false,
  });
  expect(chooseGuardedMcts(view, seat, smallMcts, "M1", seededRandom(9))).toEqual(choice);
  expect(Object.values(createMctsScratch(64)).every((field) => ArrayBuffer.isView(field))).toBe(
    true,
  );
});

test.each([
  { label: "中盤", ...positions[1]! },
  { label: "終盤", ...positions[2]! },
  { label: "脱落後", ...dropped },
])("候補 M1 は $label で合法な手を選ぶ", ({ view, seat }) => {
  const choice = chooseGuardedMcts(view, seat, smallMcts, "M1", seededRandom(9));
  expect(view.legalMoves).toContainEqual({ x: choice.action?.x, y: choice.action?.y });
  expect(choice.work).toBeLessThanOrEqual(smallMcts.work);
});

test("候補 M1 は終盤を読み切る探索に切り替え、ダブルスでは D と同じ手を返す", () => {
  const end = positions[2]!;
  const choice = chooseGuardedMcts(end.view, end.seat, smallMcts, "M1", seededRandom(9));
  expect(choice).toMatchObject({ iterations: 0, nodes: 0, endgame: "complete" });
  const { view, seat } = paired.value;
  expect(chooseRatedCandidate(view, seat, "M1", seededRandom(9))).toEqual(
    chooseRatedCandidate(view, seat, "D", seededRandom(9)),
  );
});

test("候補 M1 は仕事・ノードを使い切った試行の途中でも合法手を返す", () => {
  const { view, seat } = positions[0]!;
  const workBound = chooseGuardedMcts(
    view,
    seat,
    { ...smallMcts, work: 3_000 },
    "M1",
    seededRandom(9),
  );
  const nodeBound = chooseGuardedMcts(
    view,
    seat,
    { ...smallMcts, nodes: 12 },
    "M1",
    seededRandom(9),
  );
  expect(workBound.work).toBeLessThanOrEqual(3_000);
  expect(workBound.iterations).toBeLessThan(smallMcts.iterations);
  expect(nodeBound.nodes).toBeLessThanOrEqual(12);
  expect(nodeBound.iterations).toBeLessThan(smallMcts.iterations);
  for (const { action } of [workBound, nodeBound])
    expect(view.legalMoves).toContainEqual({ x: action?.x, y: action?.y });
});

test("候補 M1 は速い盤の合法手が規則とずれたときに D で指す", () => {
  const { view, seat } = positions[0]!;
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const moves = vi.spyOn(FastPosition.prototype, "legalMoves").mockReturnValueOnce(0);
  try {
    const fallback = chooseRatedCandidate(view, seat, "D", seededRandom(9));
    expect(chooseGuardedMcts(view, seat, smallMcts, "M1", seededRandom(9))).toMatchObject({
      action: fallback,
      mismatch: true,
    });
    expect(logged).toHaveBeenCalledOnce();
  } finally {
    moves.mockRestore();
    logged.mockRestore();
  }
});
