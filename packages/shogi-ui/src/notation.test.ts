import { expect, test } from "vitest";
import { shogiMoveNotation, type NotationMove } from "./notation";

const to = { x: 4, y: 4 };
const pawn = { kind: "pawn", promoted: false } as const;
const gold = { kind: "gold", promoted: false } as const;
const dragon = { kind: "rook", promoted: true } as const;

function candidate(x: number, y: number, piece = gold as NotationMove["piece"]): NotationMove {
  return { action: { type: "move", from: { x, y }, to, promote: false }, piece };
}

test("筋と段、同、成と不成、駒打ちを表す", () => {
  const { action } = candidate(4, 5, pawn);
  const promoted = { ...action, promote: true };
  const input = {
    action,
    piece: pawn,
    legalMoves: [{ action, piece: pawn }],
    previousDestination: null,
    side: "south",
  } as const;
  expect(shogiMoveNotation(input)).toBe("5五歩");
  expect(shogiMoveNotation({ ...input, previousDestination: to })).toBe("同歩");
  expect(shogiMoveNotation({ ...input, action: promoted })).toBe("5五歩成");
  expect(
    shogiMoveNotation({
      ...input,
      legalMoves: [...input.legalMoves, { action: promoted, piece: pawn }],
    }),
  ).toBe("5五歩不成");
  expect(
    shogiMoveNotation({
      ...input,
      action: { type: "drop", piece: "silver", to: { x: 2, y: 5 } },
    }),
  ).toBe("7六銀打");
});

test.each([
  ["上", candidate(5, 5), candidate(5, 4)],
  ["引", candidate(4, 3), candidate(5, 5)],
  ["寄", candidate(5, 4), candidate(5, 5)],
  ["右", candidate(5, 5), candidate(3, 5)],
  ["左", candidate(3, 5), candidate(5, 5)],
  ["直", candidate(4, 5), candidate(5, 5)],
])("同じ駒の移動元を「%s」で区別する", (suffix, move, other) => {
  expect(
    shogiMoveNotation({
      ...move,
      legalMoves: [move, other],
      previousDestination: null,
      side: "south",
    }),
  ).toBe(`5五金${suffix}`);
});

test.each([
  ["north", candidate(3, 3), candidate(5, 3), "右"],
  ["west", candidate(3, 3), candidate(3, 5), "左"],
  ["east", candidate(5, 3), candidate(5, 5), "右"],
] as const)("%s から見た左右で区別する", (side, move, other, suffix) => {
  expect(
    shogiMoveNotation({
      ...move,
      legalMoves: [move, other],
      previousDestination: null,
      side,
    }),
  ).toBe(`5五金${suffix}`);
});

test("四人将棋だけ区別できない龍の縦移動を「直」「直上」「直引」で区別する", () => {
  const move = candidate(4, 5, dragon);
  const retreat = candidate(4, 3, dragon);
  const legalMoves = [move, candidate(3, 5, dragon), candidate(5, 5, dragon)];
  const input = { ...move, legalMoves, previousDestination: null, side: "south" } as const;
  expect(() => shogiMoveNotation(input)).toThrow("区別できません");
  expect(shogiMoveNotation({ ...input, allowDragonStraight: true })).toBe("5五龍直");
  const all = [...legalMoves, retreat, candidate(3, 3, dragon), candidate(5, 3, dragon)];
  expect(shogiMoveNotation({ ...input, legalMoves: all, allowDragonStraight: true })).toBe(
    "5五龍直上",
  );
  expect(
    shogiMoveNotation({
      ...input,
      ...retreat,
      legalMoves: all,
      allowDragonStraight: true,
    }),
  ).toBe("5五龍直引");
});
