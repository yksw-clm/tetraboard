import { seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import { actionOf, FastPosition, FastWork } from "../src/cpu/fast/position.ts";
import { applyAction } from "../src/engine/game.ts";
import { applyLegalMove, getLegalMoves } from "../src/engine/transition.ts";
import { sides, type FourShogiState } from "../src/engine/types.ts";
import { fourShogi } from "../src/index.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { drop, fixture, move, succeeded } from "./helpers.ts";

function compare(state: FourShogiState, verifyMate = false) {
  // CPU は千日手を数えないため repetitions を除く。駒 ID は攻撃履歴が参照するので比較する。
  const input = { ...state, repetitions: {} };
  const fast = new FastPosition(input, new FastWork());
  const expected = getLegalMoves(input);
  const actual = fast.legalMoves();
  expect(actual.map(actionOf)).toEqual(expected.map(({ action }) => action));
  for (const [index, candidate] of actual.entries()) {
    const reference = applyLegalMove(input, input.turn!, expected[index]!).state;
    assert.deepEqual(fast.advance(candidate).toState(), { ...reference, repetitions: {} });
    if (verifyMate) {
      const mated = reference.eliminations.reduce(
        (mask, entry) =>
          entry.reason === "checkmate" &&
          !input.eliminations.some((previous) => previous.side === entry.side)
            ? mask | (1 << sides.indexOf(entry.side))
            : mask,
        0,
      );
      const fastMated = sides.reduce(
        (mask, _, side) => mask | (Number(fast.isMateAfter(candidate, side)) << side),
        0,
      );
      assert.equal(fastMated, mated);
      assert.equal(fast.checksAfter(candidate) & mated, mated);
    }
  }
  expect(fast.toState()).toEqual(input);
  return actual.map(actionOf);
}

test.each([
  ["singles", true, 31, [0, 19, 39]],
  ["singles", true, 102, [7, 24, 42]],
  ["singles", false, 30, [10, 38]],
  ["doubles", true, 51, [5, 28]],
  ["doubles", false, 82, [7, 26]],
] as const)(
  "%s / 三人攻撃禁止 %s / 種 %s の対局から集めた局面が一致する",
  (mode, restricted, seed, plies) => {
    const random = seededRandom(seed);
    const context = { random, now: 0 };
    let state = initial(mode, restricted);
    let sampled = 0;
    while (state.status === "playing" && state.moveNumber <= plies.at(-1)!) {
      if (plies.some((ply) => ply === state.moveNumber)) {
        compare(state);
        sampled++;
      }
      const seat = state.sides!.indexOf(state.turn);
      const view = fourShogi.view(state, { kind: "seat", seat });
      const action = fourShogi.cpu!.choose(view, seat, 1, random)!;
      const decision = fourShogi.decide(state, seat, action, context);
      if (!decision.ok) throw new Error(decision.reason);
      state = decision.events.reduce(fourShogi.apply, state);
    }
    expect(sampled).toBeGreaterThanOrEqual(2);
  },
);

test("304 手の局面が一致する", () => {
  expect(compare(heavyCpuPosition())).toHaveLength(304);
});

test("王手、打ち歩詰め、三人攻撃制限の局面が一致する", () => {
  compare(
    fixture({
      threePlayerAttackProhibited: true,
      kings: { south: "E9" },
      pieces: [{ side: "west", kind: "rook", at: "E1" }],
      hands: { south: { gold: 1 } },
    }),
    true,
  );
  const pawnMate = fixture({
    kings: { north: "E1" },
    pieces: [
      { side: "south", kind: "rook", at: "D4" },
      { side: "south", kind: "rook", at: "F4" },
      { side: "south", kind: "gold", at: "E3" },
    ],
    hands: { south: { pawn: 1 } },
  });
  expect(compare(pawnMate, true)).not.toContainEqual(drop("pawn", "E2"));
  const restricted = fixture({
    threePlayerAttackProhibited: true,
    pieces: [
      { side: "south", kind: "pawn", at: "D5" },
      { side: "west", kind: "gold", at: "D3" },
    ],
    attackRelations: (["east", "north"] as const).map((attacker) => ({
      attacker,
      target: "west",
      reasons: ["check"],
      targetPieceIds: [],
      pendingSides: sides.filter((side) => side !== attacker),
    })),
  });
  expect(compare(restricted, true)).not.toContainEqual(move("D5", "D4"));
});

test.each(["singles", "doubles"] as const)("同時の詰みと終局が一致する (%s)", (mode) => {
  const state = fixture({
    mode,
    threePlayerAttackProhibited: true,
    kings: { south: "E9", ...(mode === "doubles" ? { north: "I9", east: "I1" } : {}) },
    pieces: [
      { side: "south", kind: "rook", at: "E2" },
      { side: "south", kind: "gold", at: "B3" },
      { side: "south", kind: "gold", at: "H3" },
    ],
    eliminations:
      mode === "doubles" ? [] : [{ side: "east", rank: 4, reason: "resigned", group: 1 }],
  });
  expect(compare(state, true)).toContainEqual(move("E2", "E1"));
  const mate = getLegalMoves(state).find(
    ({ action }) => JSON.stringify(action) === JSON.stringify(move("E2", "E1")),
  )!;
  const result = applyLegalMove(state, "south", mate).state;
  expect(result.status).toBe("finished");
  expect(result.eliminations).toHaveLength(mode === "doubles" ? 2 : 3);
  expect(compare(result)).toEqual([]);
});

test("合法手なしの脱落と詰みでの持ち駒の破棄が一致する", () => {
  const stuck = fixture({
    pieces: [
      { side: "south", kind: "gold", at: "B3" },
      { side: "south", kind: "gold", at: "C2" },
      { side: "south", kind: "pawn", at: "F6" },
    ],
  });
  compare(stuck, true);
  expect(
    succeeded(applyAction(stuck, "south", move("F6", "F5"))).state.eliminations,
  ).toContainEqual({
    side: "west",
    rank: 4,
    group: 1,
    reason: "no_legal_actions",
  });

  const forced = fixture({
    threePlayerAttackProhibited: true,
    kings: { north: "E1" },
    pieces: [
      { side: "south", kind: "rook", at: "I5" },
      { side: "south", kind: "gold", at: "I7" },
      { side: "south", kind: "gold", at: "H8" },
    ],
    hands: { east: { pawn: 1, gold: 1 } },
  });
  compare(forced, true);
  expect(
    succeeded(applyAction(forced, "south", move("I7", "I8"))).state.discardedHands.east,
  ).toMatchObject({ pawn: 1, gold: 1 });
});
