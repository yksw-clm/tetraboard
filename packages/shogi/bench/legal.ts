import assert from "node:assert/strict";
import { SearchPosition, encode } from "../src/cpu/position.ts";
import { fromEngine } from "../src/action.ts";
import { seededRandom } from "@tetraboard/game-core";
import { createInitialState, applyAction, getLegalActions } from "../src/engine/game.ts";
import { isInCheck } from "../src/engine/board.ts";
import { getOrdinaryMoves } from "../src/engine/moves.ts";
import { otherSide } from "../src/engine/types.ts";
const [gamesArg = "40", seedArg = "1000"] = process.argv.slice(2);
if (gamesArg === "--help") {
  console.log("legal [games] [seed]");
  process.exit(0);
}
const games = Number(gamesArg);
const seedStart = Number(seedArg);
if (
  !Number.isSafeInteger(games) ||
  games < 1 ||
  ![seedStart, seedStart + games - 1].every(Number.isSafeInteger) ||
  process.argv.length > 4
) {
  throw new Error("Invalid legal arguments. Use --help.");
}
let count = 0;
let checks = 0;
let checked = 0;
let wide = 0;
const byMove = (a: number, b: number) => a - b;
for (let game = 0; game < games; game++) {
  const random = seededRandom(seedStart + game);
  let state = createInitialState();
  while (state.status === "playing") {
    const side = state.turn;
    const fast = new SearchPosition(state);
    const actions = getLegalActions(state);
    const canonical = actions.map((action) => encode(fromEngine(action))).toSorted(byMove);
    assert.deepEqual(fast.moves().toSorted(byMove), canonical);
    if (count % 21 === 0) {
      const checking = getOrdinaryMoves(state, side)
        .filter(({ state: next }) => isInCheck(next, otherSide(side)))
        .map(({ action }) => encode(fromEngine(action)))
        .toSorted(byMove);
      assert.deepEqual(fast.moves("checks").toSorted(byMove), checking);
      checks++;
    }
    if (fast.inCheck()) checked++;
    if (actions.length >= 200) wide++;
    const action = actions[Math.floor(random() * actions.length)]!;
    const move = encode(fromEngine(action));
    const result = applyAction(state, side, action);
    assert(result.ok);
    const capture = fast.play(move);
    const rebuilt = new SearchPosition({ ...result.state, turn: otherSide(side) });
    assert.deepEqual(fast, rebuilt);
    fast.undo(move, capture);
    assert.deepEqual(fast, new SearchPosition(state));
    state = result.state;
    count++;
  }
}
console.log(
  JSON.stringify(
    { games, seedStart, positions: count, checkSubsets: checks, checked, wide },
    null,
    2,
  ),
);
