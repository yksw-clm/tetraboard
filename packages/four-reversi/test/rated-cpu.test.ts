import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { play } from "../bench/game.ts";
import { chooseCpuAction, readSearchProgress } from "../src/cpu/choose.ts";
import { fourReversi, type FourReversiView } from "../src/index.ts";
import {
  chooseRatedCandidate,
  ratedCandidates,
  type RatedCandidate,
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
} as const satisfies Record<RatedCandidate, unknown>;

test.each(Object.keys(expected) as RatedCandidate[])(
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

test.each(Object.keys(expected) as RatedCandidate[])(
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

test.each(Object.keys(expected) as RatedCandidate[])(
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
