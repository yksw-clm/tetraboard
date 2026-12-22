import { replay, seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { activeSeats, fourGomoku as game, legalMoves, type FourGomokuEvent } from "../src/index.ts";

import { fixtures, markToColor } from "./replay-fixtures.ts";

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
