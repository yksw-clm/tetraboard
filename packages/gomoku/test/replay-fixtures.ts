import type { Point } from "./helpers.ts";

export const fixedGames: ReadonlyArray<{
  name: string;
  forbiddenRules: boolean;
  moves: readonly Point[];
  whiteRow: string;
  blackLength: number;
}> = [
  {
    name: "禁手ありの五連",
    forbiddenRules: true,
    moves: [
      [0, 7],
      [0, 0],
      [1, 7],
      [2, 0],
      [2, 7],
      [4, 0],
      [3, 7],
      [6, 0],
      [4, 7],
    ],
    whiteRow: "W.W.W.W........",
    blackLength: 5,
  },
  {
    name: "禁手なしの長連",
    forbiddenRules: false,
    moves: [
      [0, 7],
      [0, 0],
      [1, 7],
      [2, 0],
      [2, 7],
      [4, 0],
      [4, 7],
      [6, 0],
      [5, 7],
      [8, 0],
      [3, 7],
    ],
    whiteRow: "W.W.W.W.W......",
    blackLength: 6,
  },
];
