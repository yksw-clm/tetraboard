import { replay, seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { gomoku, legalMoves, type GomokuEvent } from "../src/index.ts";
import { applyAll, moveEvents, rowsBoard, type Point } from "./helpers.ts";

const fixedGames: ReadonlyArray<{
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

test.each(fixedGames)(
  "旧版の棋譜 $name を再生する",
  ({ forbiddenRules, moves, whiteRow, blackLength }) => {
    const settings = { ...gomoku.defaultSettings, forbiddenRules };
    const events: GomokuEvent[] = [{ type: "started", at: 0, black: 0 }];
    moves.forEach(([x, y], index) => {
      events.push({ type: "placed", at: index + 1, seat: index % 2, x, y });
    });
    const state = replay(gomoku, {
      gameId: gomoku.id,
      rulesVersion: 1,
      settings,
      seatCount: 2,
      events,
    });
    const rows = Array.from({ length: 15 }, () => "...............");
    rows[0] = whiteRow;
    rows[7] = "K".repeat(blackLength).padEnd(15, ".");
    const lines = [Array.from({ length: blackLength }, (_, x) => ({ x, y: 7 }))];
    expect(state.board).toEqual(rowsBoard(rows));
    expect(state.end).toEqual({ reason: "five", winner: 0, lines });
    expect(gomoku.outcome(state)?.detail).toEqual({
      reason: "five",
      stones: [blackLength, blackLength - 1],
      lines,
    });
  },
);

// 種 0 は手番側の投了、種 1 は手番外の退出、種 2 は着手だけで終局する棋譜を確かめる。
// 種 3 と 4 も着手だけの棋譜なので、各モードで種 2 に代表させる。
const cases = (["禁手あり", "禁手なし"] as const).flatMap((mode) =>
  [0, 1, 2].map((seed) => [mode, seed] as const),
);

// 禁手ありでは終局まで各手番の合法手を調べるため、時間がかかる。
test.each(cases)("%sの自己対局を乱数種 %i で再生する", { timeout: 15_000 }, (mode, seed) => {
  const settings = { ...gomoku.defaultSettings, forbiddenRules: mode === "禁手あり" };
  const random = seededRandom(seed + 1);
  const initial = gomoku.initialState(settings, 2);
  const events = [...gomoku.setup(initial, { now: 0, random })];
  let state = applyAll(initial, events);
  for (let now = 1; state.turn !== null && now <= 225; now++) {
    const moves = legalMoves(state);
    expect(moves.length).toBeGreaterThan(0);
    const square = moves[Math.floor(random() * moves.length)]!;
    let next: readonly GomokuEvent[];
    if (seed === 0 && now === 7) {
      next = gomoku.forfeit(state, state.turn, "resigned", { now, random });
    } else if (seed === 1 && now === 8) {
      next = gomoku.forfeit(state, 1 - state.turn, "left", { now, random });
    } else {
      next = moveEvents(state, square, now);
    }
    expect(next.length).toBeGreaterThan(0);
    events.push(...next);
    state = applyAll(state, next);
  }
  expect(state.end).not.toBeNull();
  const record = {
    gameId: gomoku.id,
    rulesVersion: gomoku.rulesVersion,
    settings,
    seatCount: 2,
    events,
  };
  expect(replay(gomoku, JSON.parse(JSON.stringify(record)) as typeof record)).toEqual(state);
});
