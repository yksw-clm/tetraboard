import { seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import { fromEngine } from "../src/action.ts";
import { actionOf, FastPosition, FastWork } from "../src/cpu/fast/position.ts";
import { applyAction } from "../src/engine/game.ts";
import { requiresAttackFiltering } from "../src/engine/attacks.ts";
import { applyLegalMove, getLegalMoves } from "../src/engine/transition.ts";
import {
  sides,
  type FourShogiAction,
  type FourShogiState,
  type HandPieceKind,
} from "../src/engine/types.ts";
import { fourShogi } from "../src/index.ts";
import { heavyCpuPosition, initial } from "./cpu-helpers.ts";
import { drop, fixture, move, succeeded } from "./helpers.ts";

function compare(
  state: FourShogiState,
  verifyMate = false,
  advances: (action: FourShogiAction) => boolean = () => true,
) {
  // CPU は千日手を数えないため repetitions を除く。駒 ID は攻撃履歴が参照するので比較する。
  const input = { ...state, repetitions: {} };
  const fast = new FastPosition(input, new FastWork());
  const expected = getLegalMoves(input);
  const actual = fast.legalMoves();
  expect(actual.map(actionOf)).toEqual(expected.map(({ action }) => action));
  for (const [index, candidate] of actual.entries()) {
    if (!advances(actionOf(candidate))) continue;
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

// 速い局面の比べ合わせを確かめるテストなので、局面へは CPU で指さずに、決まった種で合法手から
// 選んで進める。CPU に指させると、比べ合わせより CPU の読みに時間がかかり、CI が混むと時間切れになる。
// CPU の手は cpu.test.ts で確かめる（ADR 0054）。駒を取る手と王手を多めに選び、脱落のあとの局面と
// 持ち駒を打つ手の多い局面を通す。種や手数を変えて通らなくなったら気づけるよう、その数も確かめる。
test.each([
  { mode: "singles", restricted: true, seed: 15, plies: [0, 19, 24], eliminated: 2, manyDrops: 2 },
  { mode: "singles", restricted: true, seed: 3, plies: [6, 17, 22], eliminated: 1, manyDrops: 3 },
  { mode: "singles", restricted: false, seed: 40, plies: [12, 32], eliminated: 1, manyDrops: 2 },
  { mode: "doubles", restricted: true, seed: 2, plies: [13, 29], eliminated: 0, manyDrops: 2 },
  { mode: "doubles", restricted: false, seed: 1, plies: [6, 20], eliminated: 0, manyDrops: 2 },
] as const)(
  "$mode / 三人攻撃禁止 $restricted / 種 $seed で指し進めた局面が一致する",
  ({ mode, restricted, seed, plies, eliminated, manyDrops }) => {
    const random = seededRandom(seed);
    let state: FourShogiState = { ...initial(mode, restricted), repetitions: {} };
    const seen = { sampled: 0, eliminated: 0, manyDrops: 0 };
    while (state.status === "playing" && state.moveNumber <= plies.at(-1)!) {
      const expected = getLegalMoves(state);
      if (plies.some((ply) => ply === state.moveNumber)) {
        compare(state);
        seen.sampled++;
        if (state.eliminations.length > 0) seen.eliminated++;
        if (expected.filter(({ action }) => action.type === "dropPiece").length >= 30) {
          seen.manyDrops++;
        }
      }
      const fast = new FastPosition(state, new FastWork());
      const actual = fast.legalMoves();
      const tactical = actual.flatMap((candidate, index) =>
        candidate.captured || fast.checksAfter(candidate) ? [index] : [],
      );
      const pool = tactical.length && random() < 0.6 ? tactical : actual.map((_, index) => index);
      const index = pool[Math.floor(random() * pool.length)]!;
      state = { ...applyLegalMove(state, state.turn!, expected[index]!).state, repetitions: {} };
    }
    expect(seen).toEqual({ sampled: plies.length, eliminated, manyDrops });
  },
);

// 合法手 304 件の局面。判定の関数で 1 手ずつ進めるのが重く、まとめて 1 つのテストにすると CI が混んだときに
// 時間切れになる。合法手の並びはどれでも全件比べ、進めた局面は手の種類ごとに分けて比べる。分け方で漏れが
// ないよう、種類ごとの数も確かめる。
test.each([
  {
    kind: "盤上の駒を動かす手",
    count: 3,
    pick: (action: FourShogiAction) => action.type === "movePiece",
  },
  ...(["rook", "silver", "gold", "pawn"] as const).map((piece) => ({
    kind: `${piece} を打つ手`,
    count: piece === "pawn" ? 70 : 77,
    pick: (action: FourShogiAction) => action.type === "dropPiece" && action.pieceKind === piece,
  })),
])("304 手の局面で、$kind を進めた局面が一致する", ({ count, pick }) => {
  const actions = compare(heavyCpuPosition(), false, pick);
  expect(actions).toHaveLength(304);
  expect(actions.filter(pick)).toHaveLength(count);
});

test("手番を替えた局面の合法手が一致する", () => {
  const state = fixture({
    turn: "south",
    threePlayerAttackProhibited: true,
    kings: { south: "E9" },
    pieces: [{ side: "west", kind: "rook", at: "E1" }],
    hands: { south: { gold: 1 } },
    attackRelations: [
      {
        attacker: "west",
        target: "south",
        reasons: ["check"],
        targetPieceIds: [],
        pendingSides: ["south", "east"],
      },
    ],
    recaptureSquares: { south: [{ x: 4, y: 0 }], west: [{ x: 4, y: 8 }] },
  });
  const work = new FastWork();
  const fast = new FastPosition(state, work);
  fast.legalMoves();
  const used = work.used;
  const next = fast.withTurn(sides.indexOf("west"));
  expect(work.used).toBe(used + 1);
  expect(next.checks).toBe(fast.checks);
  assert(state.status === "playing");
  const expected: FourShogiState = {
    ...state,
    turn: "west",
    attackRelations: [{ ...state.attackRelations[0]!, pendingSides: ["east"] }],
    recaptureSquares: { ...state.recaptureSquares, south: [] },
  };
  expect(next.state.attackRelations).toEqual(expected.attackRelations);
  expect(next.state.recaptureSquares).toEqual(expected.recaptureSquares);
  expect(next.legalMoves().map(actionOf)).toEqual(
    getLegalMoves(expected).map(({ action }) => action),
  );
  expect(fast.state.turn).toBe("south");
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

// 深い読みは、進めた速い局面からさらに進める。親から引き継ぐ王の位置・王手・敵の組・残った陣営の
// 更新漏れは 1 手先の比較では見えないので、速い局面だけで続けて進め、毎手で判定の関数と比べる。
type Seen = { steps: number; checks: number; eliminations: number; restricted: number };

function walk(start: FourShogiState, seed: number, plies: number, seen: Seen) {
  const random = seededRandom(seed);
  let reference: FourShogiState = { ...start, repetitions: {} };
  let fast = new FastPosition(reference, new FastWork());
  let steps = 0;
  while (reference.status === "playing" && steps < plies) {
    if (requiresAttackFiltering(reference, reference.turn)) seen.restricted++;
    const expected = getLegalMoves(reference);
    const actual = fast.legalMoves();
    expect(actual.map(actionOf)).toEqual(expected.map(({ action }) => action));
    // 王手と駒取りの手を多めに選び、詰み・脱落・三人攻撃禁止の局面へ進みやすくする。
    const tactical = actual.flatMap((candidate, index) =>
      candidate.captured || fast.checksAfter(candidate) ? [index] : [],
    );
    const pool = tactical.length && random() < 0.6 ? tactical : actual.map((_, index) => index);
    const index = pool[Math.floor(random() * pool.length)]!;
    fast = fast.advance(actual[index]!);
    const eliminated = reference.eliminations.length;
    reference = {
      ...applyLegalMove(reference, reference.turn!, expected[index]!).state,
      repetitions: {},
    };
    if (reference.eliminations.length > eliminated) seen.eliminations++;
    if (fast.checks) seen.checks++;
    assert.deepEqual(fast.toState(), reference);
    const fresh = new FastPosition(reference, new FastWork());
    expect([fast.kings, fast.checks, fast.enemies, fast.active]).toEqual([
      fresh.kings,
      fresh.checks,
      fresh.enemies,
      fresh.active,
    ]);
    seen.steps++;
    steps++;
  }
  return steps;
}

test.each([
  ["singles", true],
  ["singles", false],
  ["doubles", true],
  ["doubles", false],
] as const)("%s / 三人攻撃禁止 %s で速い局面だけを続けて進めても一致する", (mode, restricted) => {
  const seen = { steps: 0, checks: 0, eliminations: 0, restricted: 0 };
  for (let seed = 1; seed <= 6; seed++) walk(initial(mode, restricted), seed, 120, seen);
  // 王手と脱落を通ったことを確かめる。三人攻撃禁止の絞り込みはシングルスの禁止ありだけで起きる。
  expect(seen.steps).toBeGreaterThan(150);
  expect(seen.checks).toBeGreaterThan(10);
  expect(seen.eliminations).toBeGreaterThan(0);
  expect(seen.restricted > 0).toBe(mode === "singles" && restricted);
});

test("深い読みどうしの対局の局面から、速い局面だけを続けて進めても一致する", () => {
  // 王手と駒取りの多い局面を得るため、仕事を絞った深い読み（段 F、仕事 20,000、種 71）どうしで
  // 指した 60 手を並べてから進める。テストのたびに読ませると時間の大半が CPU の読みになり、CI が混むと
  // 時間切れになるので、指した手を控えておく（ADR 0054）。CPU の手は cpu.test.ts などで確かめる。
  const record =
    "F8F7 B4C4 F2F3 H6G6 D8D7 B6C6 D2D3 H4G4 E8C8 B5B6 E2G2 H5H4 G9H8 A4B3 G2A2 I7H8 C8H8 B6B8 " +
    "E3E4 H4H8 C9B8 A7B8 C1B2 silver*B1 rook*G8 silver*D8 D9D8 B3B2 A2A3 A5B6 D1E2 H8G8 F9G8 B2B1 " +
    "A3B3 B6A7 B3B1 G4F4 silver*C2 B8C9 B1B9+ rook*A8 rook*D1 E1F2 rook*B8 D1F1 F2F1 B8B9+ " +
    "silver*C8 rook*H9 E9E8 silver*F9 E8D9 F9G8+ gold*E9 H9H8+ B9B1 gold*E1 B1C2 D9C9 gold*B8";
  const context = { random: seededRandom(71), now: 0 };
  let state = initial("singles", true);
  const seen = { steps: 0, checks: 0, eliminations: 0, restricted: 0 };
  for (const notation of record.split(" ")) {
    if (state.moveNumber % 20 === 19) walk(state, state.moveNumber, 15, seen);
    const [piece, at] = notation.split("*");
    const action = fromEngine(
      at
        ? drop(piece as HandPieceKind, at)
        : move(notation.slice(0, 2), notation.slice(2, 4), notation.endsWith("+")),
    );
    const decision = fourShogi.decide(state, state.sides!.indexOf(state.turn!), action, context);
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  expect(state.moveNumber).toBe(61);
  expect(seen.steps).toBeGreaterThan(20);
});
