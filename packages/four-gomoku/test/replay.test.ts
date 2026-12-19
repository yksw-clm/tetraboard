import { replay, seededRandom, type ForfeitReason } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import {
  activeSeats,
  fourGomoku as game,
  legalMoves,
  type Color,
  type EndReason,
  type FourGomokuEvent,
  type FourGomokuSettings,
  type Square,
  type Standing,
} from "../src/index.ts";

const cases = (["singles", "doubles"] as const).flatMap((mode) =>
  Array.from({ length: 20 }, (_, seed) => [mode, seed + 1] as const),
);

test.each(cases)("%s を乱数種 %s で進めた棋譜を再生できる", (mode, seed) => {
  const random = seededRandom(seed);
  const settings = { ...game.defaultSettings, mode };
  const initial = game.initialState(settings, 4);
  const events: FourGomokuEvent[] = [...game.setup(initial, { now: 0, random })];
  let state = events.reduce(game.apply, initial);
  for (let now = 1; state.turn !== null; now++) {
    const ctx = { now, random };
    if (seed % 3 !== 0 && [5, 10, 15].includes(now)) {
      const seat =
        seed % 2 === 0
          ? state.turn
          : activeSeats(state).find((candidate) => candidate !== state.turn)!;
      const forfeits = game.forfeit(state, seat, "left", ctx);
      if (forfeits.length !== 1) throw new Error("脱落の出来事が一つ必要です");
      events.push(...forfeits);
      state = forfeits.reduce(game.apply, state);
    } else {
      const moves = legalMoves(state);
      const square = moves[Math.floor(random() * moves.length)]!;
      const result = game.decide(state, state.turn, { type: "place", ...square }, ctx);
      if (!result.ok) throw new Error(result.reason);
      events.push(...result.events);
      state = result.events.reduce(game.apply, state);
    }
  }
  expect(state.end).not.toBeNull();
  const record = {
    gameId: game.id,
    rulesVersion: game.rulesVersion,
    settings,
    seatCount: 4,
    events,
  };
  expect(replay(game, JSON.parse(JSON.stringify(record)) as typeof record)).toEqual(state);
});

interface Fixture {
  readonly name: string;
  readonly mode: FourGomokuSettings["mode"];
  readonly colors: readonly Color[];
  readonly actions: readonly RecordedAction[];
  readonly board: readonly string[];
  readonly reason: EndReason;
  readonly standings: readonly Standing[];
  readonly lines: readonly (readonly Square[])[];
  readonly winners: readonly number[];
}

const markToColor = { b: "black", w: "white", r: "red", u: "blue" } as const;
type StoneMark = keyof typeof markToColor;
type RecordedAction = readonly [StoneMark, number, number] | readonly [StoneMark, ForfeitReason];

// 旧版の4局。盤と連は保存済みの最終局面から、色は participants の席順から写した。
const fixtures: readonly Fixture[] = [
  {
    name: "doubles-elimination",
    mode: "doubles",
    colors: ["black", "white", "red", "blue"],
    actions: [["r", "left"]],
    board: [
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    reason: "team_eliminated",
    standings: [],
    lines: [],
    winners: [1, 3],
  },
  {
    name: "doubles-mixed",
    mode: "doubles",
    colors: ["black", "white", "red", "blue"],
    actions: [
      ["b", 0, 0],
      ["w", 0, 10],
      ["r", 1, 0],
      ["u", 0, 12],
      ["b", 2, 0],
      ["w", 2, 10],
      ["r", 3, 0],
      ["u", 2, 12],
      ["b", 4, 0],
    ],
    board: [
      "brbrb..........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "w.w............",
      "...............",
      "u.u............",
      "...............",
      "...............",
    ],
    reason: "five",
    standings: [],
    lines: [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 3, y: 0 },
        { x: 4, y: 0 },
      ],
    ],
    winners: [0, 2],
  },
  {
    name: "singles-full",
    mode: "singles",
    colors: ["black", "white", "red", "blue"],
    actions: [
      ["b", 2, 0],
      ["w", 5, 0],
      ["r", 4, 0],
      ["u", 0, 0],
      ["b", 3, 0],
      ["w", 6, 0],
      ["r", 10, 0],
      ["u", 1, 0],
      ["b", 7, 0],
      ["w", 8, 0],
      ["r", 0, 1],
      ["u", 2, 1],
      ["b", 13, 0],
      ["w", 9, 0],
      ["r", 1, 1],
      ["u", 4, 1],
      ["b", 10, 1],
      ["w", 11, 0],
      ["r", 3, 1],
      ["u", 5, 1],
      ["b", 14, 1],
      ["w", 12, 0],
      ["r", 6, 1],
      ["u", 8, 1],
      ["b", 2, 2],
      ["w", 14, 0],
      ["r", 7, 1],
      ["u", 9, 1],
      ["b", 7, 2],
      ["w", 11, 1],
      ["r", 0, 2],
      ["u", 13, 1],
      ["b", 13, 2],
      ["w", 12, 1],
      ["r", 3, 2],
      ["u", 1, 2],
      ["b", 0, 3],
      ["w", 5, 2],
      ["r", 6, 2],
      ["u", 4, 2],
      ["b", 1, 3],
      ["w", 3, 3],
      ["r", 8, 2],
      ["u", 9, 2],
      ["b", 2, 3],
      ["w", 5, 3],
      ["r", 10, 2],
      ["u", 12, 2],
      ["b", 5, 4],
      ["w", 6, 3],
      ["r", 11, 2],
      ["u", 8, 3],
      ["b", 6, 4],
      ["w", 13, 3],
      ["r", 14, 2],
      ["u", 9, 3],
      ["b", 9, 4],
      ["w", 0, 4],
      ["r", 4, 3],
      ["u", 10, 3],
      ["b", 10, 4],
      ["w", 4, 4],
      ["r", 7, 3],
      ["u", 11, 3],
      ["b", 14, 4],
      ["w", 11, 4],
      ["r", 12, 3],
      ["u", 1, 4],
      ["b", 2, 5],
      ["w", 12, 4],
      ["r", 14, 3],
      ["u", 2, 4],
      ["b", 6, 5],
      ["w", 4, 5],
      ["r", 7, 4],
      ["u", 3, 4],
      ["b", 10, 5],
      ["w", 12, 5],
      ["r", 13, 4],
      ["u", 8, 4],
      ["b", 3, 6],
      ["w", 13, 5],
      ["r", 5, 5],
      ["u", 0, 5],
      ["b", 11, 6],
      ["w", 14, 5],
      ["r", 7, 5],
      ["u", 1, 5],
      ["b", 2, 7],
      ["w", 0, 6],
      ["r", 9, 5],
      ["u", 3, 5],
      ["b", 4, 7],
      ["w", 1, 6],
      ["r", 7, 6],
      ["u", 8, 5],
      ["b", 6, 7],
      ["w", 2, 6],
      ["r", 8, 7],
      ["u", 11, 5],
      ["b", 7, 7],
      ["w", 4, 6],
      ["r", 11, 7],
      ["u", 5, 6],
      ["b", 1, 8],
      ["w", 8, 6],
      ["r", 12, 7],
      ["u", 6, 6],
      ["b", 6, 8],
      ["w", 9, 6],
      ["r", 13, 7],
      ["u", 10, 6],
      ["b", 7, 8],
      ["w", 12, 6],
      ["r", 0, 8],
      ["u", 14, 6],
      ["b", 12, 8],
      ["w", 13, 6],
      ["r", 2, 8],
      ["u", 0, 7],
      ["b", 0, 9],
      ["w", 1, 7],
      ["r", 4, 8],
      ["u", 10, 7],
      ["b", 6, 9],
      ["w", 3, 7],
      ["r", 10, 8],
      ["u", 9, 8],
      ["b", 2, 10],
      ["w", 5, 7],
      ["r", 14, 8],
      ["u", 11, 8],
      ["b", 13, 10],
      ["w", 9, 7],
      ["r", 5, 9],
      ["u", 2, 9],
      ["b", 1, 11],
      ["w", 14, 7],
      ["r", 10, 9],
      ["u", 3, 9],
      ["b", 2, 11],
      ["w", 3, 8],
      ["r", 0, 10],
      ["u", 8, 9],
      ["b", 3, 11],
      ["w", 5, 8],
      ["r", 3, 10],
      ["u", 9, 9],
      ["b", 4, 11],
      ["w", 8, 8],
      ["r", 6, 10],
      ["u", 11, 9],
      ["b", 7, 11],
      ["w", 13, 8],
      ["r", 11, 10],
      ["u", 12, 9],
      ["b", 12, 11],
      ["w", 1, 9],
      ["r", 12, 10],
      ["u", 14, 9],
      ["b", 3, 12],
      ["w", 4, 9],
      ["r", 0, 11],
      ["u", 1, 10],
      ["b", 4, 12],
      ["w", 7, 9],
      ["r", 8, 11],
      ["u", 4, 10],
      ["b", 7, 12],
      ["w", 13, 9],
      ["r", 11, 11],
      ["u", 5, 10],
      ["b", 2, 13],
      ["w", 7, 10],
      ["r", 0, 12],
      ["u", 8, 10],
      ["b", 4, 13],
      ["w", 9, 10],
      ["r", 1, 12],
      ["u", 10, 10],
      ["b", 8, 13],
      ["w", 5, 11],
      ["r", 9, 12],
      ["u", 14, 10],
      ["b", 10, 13],
      ["w", 9, 11],
      ["r", 12, 12],
      ["u", 6, 11],
      ["b", 12, 13],
      ["w", 2, 12],
      ["r", 13, 12],
      ["u", 10, 11],
      ["b", 13, 13],
      ["w", 5, 12],
      ["r", 3, 13],
      ["u", 13, 11],
      ["b", 1, 14],
      ["w", 14, 12],
      ["r", 5, 13],
      ["u", 14, 11],
      ["b", 3, 14],
      ["w", 0, 13],
      ["r", 6, 13],
      ["u", 6, 12],
      ["b", 5, 14],
      ["w", 1, 13],
      ["r", 14, 13],
      ["u", 8, 12],
      ["b", 7, 14],
      ["w", 7, 13],
      ["r", 0, 14],
      ["u", 10, 12],
      ["b", 8, 14],
      ["w", 9, 13],
      ["r", 4, 14],
      ["u", 11, 12],
      ["b", 9, 14],
      ["w", 11, 13],
      ["r", 6, 14],
      ["u", 10, 14],
      ["b", 11, 14],
      ["w", 2, 14],
      ["r", 12, 14],
      ["u", 14, 14],
      ["b", 13, 14],
    ],
    board: [
      "uubbrwwbwwrwwbw",
      "rruruurruubwwub",
      "rubruwrbrurrubr",
      "bbbwrwwruuuurwr",
      "wuuuwbbrubbwwrb",
      "uubuwrbrurbuwww",
      "wwwbwuurwwubwwu",
      "uwbwbwbbrwurrrw",
      "rbrwrwbbwurubwr",
      "bwuuwrbwuuruuwu",
      "rubruurwuwurrbu",
      "rbbbbwubrwurbuu",
      "rrwbbwuburuurrw",
      "wwbrbrrwbwbwbbr",
      "rbwbrbrbbbubrbu",
    ],
    reason: "board_full",
    standings: [
      { seat: 0, rank: 1, reason: "board_full" },
      { seat: 1, rank: 1, reason: "board_full" },
      { seat: 2, rank: 1, reason: "board_full" },
      { seat: 3, rank: 1, reason: "board_full" },
    ],
    lines: [],
    winners: [0, 1, 2, 3],
  },
  {
    name: "singles-ranked",
    mode: "singles",
    colors: ["black", "white", "red", "blue"],
    actions: [
      ["b", 0, 0],
      ["w", 0, 2],
      ["r", 0, 4],
      ["u", 0, 6],
      ["b", 1, 0],
      ["w", 1, 2],
      ["r", 1, 4],
      ["u", 1, 6],
      ["b", 2, 0],
      ["w", 2, 2],
      ["r", 2, 4],
      ["u", 2, 6],
      ["b", 3, 0],
      ["w", 3, 2],
      ["r", 3, 4],
      ["u", 3, 6],
      ["b", 4, 0],
      ["w", 4, 2],
      ["r", 4, 4],
    ],
    board: [
      "bbbbb..........",
      "...............",
      "wwwww..........",
      "...............",
      "rrrrr..........",
      "...............",
      "uuuu...........",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
      "...............",
    ],
    reason: "ranked",
    standings: [
      { seat: 0, rank: 1, reason: "five" },
      { seat: 1, rank: 2, reason: "five" },
      { seat: 2, rank: 3, reason: "five" },
      { seat: 3, rank: 4, reason: "last_player" },
    ],
    lines: [
      [
        { x: 0, y: 0 },
        { x: 1, y: 0 },
        { x: 2, y: 0 },
        { x: 3, y: 0 },
        { x: 4, y: 0 },
      ],
      [
        { x: 0, y: 2 },
        { x: 1, y: 2 },
        { x: 2, y: 2 },
        { x: 3, y: 2 },
        { x: 4, y: 2 },
      ],
      [
        { x: 0, y: 4 },
        { x: 1, y: 4 },
        { x: 2, y: 4 },
        { x: 3, y: 4 },
        { x: 4, y: 4 },
      ],
    ],
    winners: [0],
  },
];

test.each(fixtures)("旧版の棋譜 $name の盤と結果を再現できる", (fixture) => {
  const { colors, mode } = fixture;
  const settings = { ...game.defaultSettings, mode };
  const events: FourGomokuEvent[] = [
    { type: "started", at: 0, colors },
    ...fixture.actions.map(([mark, xOrReason, y], i): FourGomokuEvent => {
      const seat = colors.indexOf(markToColor[mark]);
      const at = i + 1;
      return typeof xOrReason === "string"
        ? { type: "forfeited", seat, at, reason: xOrReason }
        : { type: "placed", seat, at, x: xOrReason, y: y! };
    }),
  ];
  const state = replay(game, {
    gameId: game.id,
    rulesVersion: game.rulesVersion,
    settings,
    seatCount: 4,
    events,
  });
  const boardMarks = { black: "b", white: "w", red: "r", blue: "u" } as const;
  expect(
    state.board.map((seat) => (seat === null ? "." : boardMarks[colors[seat]!])).join(""),
  ).toBe(fixture.board.join(""));
  expect(state.standings).toEqual(fixture.standings);
  expect(state.lines).toEqual(fixture.lines);
  expect(state.end?.reason).toBe(fixture.reason);
  expect(
    game
      .outcome(state)
      ?.placements.filter(({ rank }) => rank === 1)
      .map(({ seat }) => seat),
  ).toEqual(fixture.winners);
});
