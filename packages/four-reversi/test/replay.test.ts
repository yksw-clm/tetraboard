import { replay, seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { fourReversi, type FourReversiEvent } from "../src/index.ts";
import { applyAll, spectator } from "./helpers.ts";

const cases = (["singles", "doubles"] as const).flatMap((mode) =>
  Array.from({ length: 20 }, (_, seed) => [mode, seed] as const),
);

test.each(cases)("%s の乱数種 %s で指した棋譜を再生できる", (mode, seed) => {
  const random = seededRandom(seed + 1);
  const settings = { ...fourReversi.defaultSettings, mode };
  const initial = fourReversi.initialState(settings, 4);
  const events: FourReversiEvent[] = [...fourReversi.setup(initial, { now: 0, random })];
  let state = applyAll(initial, events);
  let forfeits = 0;
  for (let now = 1; now <= 60 && state.turn !== null; now++) {
    const seat = state.turn;
    const moves = fourReversi.view(state, spectator).legalMoves;
    expect(moves.length).toBeGreaterThan(0);
    const ctx = { now, random };
    let next: readonly FourReversiEvent[];
    if (seed % 3 !== 0 && forfeits < 3 && now === 4 + (seed % 3) + 4 * forfeits) {
      const other = [0, 1, 2, 3].find(
        (candidate) =>
          candidate !== seat && !state.eliminated.some((entry) => entry.seat === candidate),
      );
      const leaving = seed % 2 === 0 ? seat : (other ?? seat);
      next = fourReversi.forfeit(state, leaving, "left", ctx);
      forfeits++;
      if (next.length === 0) throw new Error("脱落の出来事がない");
    } else {
      const square = moves[Math.floor(random() * moves.length)]!;
      const result = fourReversi.decide(state, seat, { type: "place", ...square }, ctx);
      if (!result.ok) throw new Error(result.reason);
      next = result.events;
    }
    events.push(...next);
    state = applyAll(state, next);
    expect(state.turn === null || fourReversi.view(state, spectator).legalMoves.length > 0).toBe(
      true,
    );
  }
  expect(state.end).not.toBeNull();
  const record = {
    gameId: fourReversi.id,
    rulesVersion: fourReversi.rulesVersion,
    settings,
    seatCount: 4,
    events,
  };
  expect(replay(fourReversi, JSON.parse(JSON.stringify(record)) as typeof record)).toEqual(state);
});
