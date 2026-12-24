import { ratedCpu as cpu } from "@tetraboard/four-reversi/rated-cpu";
import { ratedCpuProblems, seededRandom } from "@tetraboard/game-core";
import { expect, test, vi } from "vitest";
import { play } from "../bench/game.ts";
import { chooseCpuAction } from "../src/cpu/choose.ts";
import { FastPosition } from "../src/cpu/fast/position.ts";
import { createMctsScratch } from "../src/cpu/mcts.ts";
import { fourReversi, type FourReversiView } from "../src/index.ts";
import { chooseGuardedMcts, ratedCandidates, type RatedCandidate } from "../src/rated-cpu/index.ts";
import { ratedCpuNames } from "../src/rated-cpu/names.ts";
import { ratedCpuRatings } from "../src/rated-cpu/ratings.ts";
import { readWork } from "../src/work.ts";
import { applyAll, board, lastEmpty, moveEvents, place, spectator, withBoard } from "./helpers.ts";

const expected = [
  {
    candidate: "A",
    id: "four-reversi-rated-1-v1",
    initial: [place(2, 3), 1155],
    middle: [place(2, 1), 786],
  },
  {
    candidate: "B",
    id: "four-reversi-rated-2-v1",
    initial: [place(2, 3), 1155],
    middle: [place(4, 0), 786],
  },
  {
    candidate: "C3",
    id: "four-reversi-rated-3-v1",
    initial: [place(2, 3), 5241],
    middle: [place(4, 0), 11_327],
  },
  {
    candidate: "B3",
    id: "four-reversi-rated-4-v1",
    initial: [place(2, 3), 1155],
    middle: [place(4, 0), 786],
  },
  {
    candidate: "D",
    id: "four-reversi-rated-5-v1",
    initial: [place(2, 3), 81_106],
    middle: [place(4, 0), 166_744],
  },
  {
    candidate: "M6",
    id: "four-reversi-rated-6-v1",
    initial: [place(6, 3), 276_905, 160, 291],
    middle: [place(1, 6), 91_075, 160, 553],
  },
  {
    candidate: "M7",
    id: "four-reversi-rated-7-v1",
    initial: [place(6, 3), 777_660, 450, 802],
    middle: [place(5, 5), 254_408, 450, 1033],
  },
] as const satisfies readonly {
  candidate: RatedCandidate;
  id: string;
  initial: readonly unknown[];
  middle: readonly unknown[];
}[];

const positions: { view: FourReversiView; seat: number }[] = [];
for (const turn of play("singles", 99, () => 0)) {
  if ([0, 25, 48].includes(turn.view.moveCount)) positions.push(turn);
  if (turn.view.moveCount === 48) break;
}
const dropped = [...play("singles", 105, () => 0, 12)].find(({ view }) => view.moveCount === 18)!;
const paired = play("doubles", 105, () => 0).next();
if (paired.done) throw new Error("ダブルスの初期局面がありません");
const doubles = paired.value;

test("公開の 7 段の ID は順番どおりで、名前と基準の値がある", () => {
  expect(ratedCpuProblems({ ...fourReversi, ratedCpu: cpu })).toEqual([]);
  expect(cpu.tiers).toEqual(expected.map(({ id }) => ({ id, rating: ratedCpuRatings[id] })));
  for (const { id } of cpu.tiers) {
    expect(ratedCpuNames[id]).toBeTruthy();
    expect(Number.isFinite(ratedCpuRatings[id])).toBe(true);
  }
  const first = positions[0]!;
  expect(() =>
    cpu.choose(first.view, first.seat, "four-reversi-rated-8-v1", seededRandom(9)),
  ).toThrow("four-reversi-rated-8-v1");
  expect(positions.map(({ view }) => view.moveCount)).toEqual([0, 25, 48]);
  expect(positions[2]!.view.board.filter((cell) => cell === null)).toHaveLength(8);
  expect(dropped.view.eliminated).toHaveLength(1);
  expect(doubles.view.mode).toBe("doubles");
});

test.each(expected)(
  "$id は決まった局面と種で手と仕事が決まる",
  ({ id, candidate, initial, middle }) => {
    const config = ratedCandidates[candidate];
    const actual = positions.slice(0, 2).map(({ view, seat }) => {
      const action = cpu.choose(view, seat, id, seededRandom(9));
      if (config.shape === "mcts") {
        const choice = chooseGuardedMcts(view, seat, config, candidate, seededRandom(9));
        return [action, choice.work, choice.iterations, choice.nodes];
      }
      return [action, readWork()];
    });
    expect(actual).toEqual([initial, middle]);
    for (const { view, seat } of positions.slice(0, 2))
      expect(cpu.choose(view, seat, id, seededRandom(9))).toEqual(
        view.moveCount === 0 ? initial[0] : middle[0],
      );
  },
);

test.each(expected)("$id は初期・中盤・終盤・脱落後・ダブルスで合法手を選ぶ", ({ id }) => {
  for (const { view, seat } of [...positions, dropped, doubles]) {
    const action = cpu.choose(view, seat, id, seededRandom(9));
    expect(view.legalMoves).toContainEqual({ x: action?.x, y: action?.y });
  }
});

test.each(expected)("$id は開始前・手番外・終局後は null を返し、唯一の合法手を選ぶ", ({ id }) => {
  const state = withBoard(lastEmpty([22, 17, 14, 10]));
  const view = fourReversi.view(state, spectator);
  const finished = applyAll(state, moveEvents(state, 7, 7));
  const waiting = fourReversi.initialState(fourReversi.defaultSettings, 4);
  const random = seededRandom(7);
  expect(cpu.choose(fourReversi.view(waiting, spectator), 0, id, random)).toBeNull();
  expect(cpu.choose(view, 1, id, random)).toBeNull();
  expect(cpu.choose(fourReversi.view(finished, spectator), 0, id, random)).toBeNull();
  expect(view.legalMoves).toEqual([{ x: 7, y: 7 }]);
  expect(cpu.choose(view, 0, id, random)).toEqual(place(7, 7));
});

test.each(expected)("$id は 1 手で単独 1 位が決まる手を選ぶ", ({ id }) => {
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
  const action = cpu.choose(view, 0, id, seededRandom(19));
  expect(action).toEqual(place(3, 4));
  const outcome = fourReversi.outcome(applyAll(state, moveEvents(state, action!.x, action!.y)));
  expect(outcome?.placements.filter(({ rank }) => rank === 1).map(({ seat }) => seat)).toEqual([0]);
});

test("段 5 は Lv3 と、ダブルスの段 6・7 は段 5 と同じ手を選ぶ", () => {
  for (const { view, seat } of positions) {
    const action = cpu.choose(view, seat, expected[4].id, seededRandom(9));
    const work = readWork();
    expect(chooseCpuAction(view, seat, 3, seededRandom(9))).toEqual(action);
    expect(readWork()).toBe(work);
  }
  const { view, seat } = doubles;
  const action = cpu.choose(view, seat, expected[4].id, seededRandom(9));
  for (const { id } of expected.slice(5))
    expect(cpu.choose(view, seat, id, seededRandom(9))).toEqual(action);
});

test.each(["M6", "M7"] as const)("候補 %s は終盤も試行し、上限を守る", (candidate) => {
  const { view, seat } = positions[2]!;
  const config = ratedCandidates[candidate];
  const choice = chooseGuardedMcts(view, seat, config, candidate, seededRandom(9));
  expect(choice.iterations).toBe(config.iterations);
  expect(choice.work).toBeLessThanOrEqual(config.work);
  expect(choice.nodes).toBeLessThanOrEqual(config.nodes);
});

test("MCTS の作業領域は型付き配列で、仕事かノードが尽きても合法手を返す", () => {
  expect(Object.values(createMctsScratch(64)).every((field) => ArrayBuffer.isView(field))).toBe(
    true,
  );
  const { view, seat } = positions[0]!;
  const config = ratedCandidates.M6;
  const workBound = chooseGuardedMcts(view, seat, { ...config, work: 3000 }, "M6", seededRandom(9));
  const nodeBound = chooseGuardedMcts(view, seat, { ...config, nodes: 12 }, "M6", seededRandom(9));
  expect(workBound.work).toBeLessThanOrEqual(3000);
  expect(workBound.iterations).toBeLessThan(config.iterations);
  expect(nodeBound.nodes).toBeLessThanOrEqual(12);
  expect(nodeBound.iterations).toBeLessThan(config.iterations);
  for (const { action } of [workBound, nodeBound])
    expect(view.legalMoves).toContainEqual({ x: action?.x, y: action?.y });
});

test("速い盤の合法手が規則とずれたときは段 5 で指す", () => {
  const { view, seat } = positions[0]!;
  const logged = vi.spyOn(console, "error").mockImplementation(() => {});
  const moves = vi.spyOn(FastPosition.prototype, "legalMoves").mockReturnValueOnce(0);
  try {
    expect(cpu.choose(view, seat, expected[5].id, seededRandom(9))).toEqual(
      cpu.choose(view, seat, expected[4].id, seededRandom(9)),
    );
    expect(logged).toHaveBeenCalledOnce();
  } finally {
    moves.mockRestore();
    logged.mockRestore();
  }
});
