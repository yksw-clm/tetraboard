import type { FourReversiView } from "../src/index.ts";
import { play } from "../bench/game.ts";
import type { RatedCandidate } from "../src/rated-cpu/index.ts";
import { place } from "./helpers.ts";

export const expected = [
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

export const positions: { view: FourReversiView; seat: number }[] = [];
for (const turn of play("singles", 99, () => 0)) {
  if ([0, 25, 48].includes(turn.view.moveCount)) positions.push(turn);
  if (turn.view.moveCount === 48) break;
}
export const dropped = [...play("singles", 105, () => 0, 12)].find(
  ({ view }) => view.moveCount === 18,
)!;
const paired = play("doubles", 105, () => 0).next();
if (paired.done) throw new Error("ダブルスの初期局面がありません");
export const doubles = paired.value;
