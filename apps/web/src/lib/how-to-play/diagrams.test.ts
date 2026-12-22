import { expect, test } from "vitest";
import { fourShogi, type FourShogiState } from "@tetraboard/four-shogi";
import { shogi } from "@tetraboard/shogi";
import { reversi, legalMoves as reversiLegalMoves } from "@tetraboard/reversi";
import { fourReversi, legalMoves as fourReversiLegalMoves } from "@tetraboard/four-reversi";
import { forbiddenReasons, gomoku } from "@tetraboard/gomoku";
import { fourGomoku } from "@tetraboard/four-gomoku";
import type { BoardStone } from "@tetraboard/stone-ui/colors";
import {
  checkFrom,
  checkPieces,
  checkTo,
  eastKing,
  emptyGomoku,
  fourReversiAfter,
  fourReversiBlocked,
  fourReversiForbidden,
  fourReversiInitial,
  fourReversiMarks,
  fourReversiMove,
  fourReversiOpeningMove,
  fourShogiInitial,
  fourShogiMoves,
  gomokuForbidden,
  reversiAfter,
  reversiInitial,
  reversiMarks,
  reversiMove,
  shogiInitial,
  shogiMoves,
} from "./diagrams.ts";

const at = 0;
const ctx = { now: 1, random: () => 0 };
const sides = ["south", "west", "north", "east"] as const;
const colors = ["black", "white", "red", "blue"] as const;
const squareOrder = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  a.y - b.y || a.x - b.x;

function seatStones(board: readonly (number | null)[], size: number): BoardStone[] {
  return board.flatMap((seat, index) => {
    const color = seat === null ? undefined : colors[seat];
    return color ? [{ x: index % size, y: Math.floor(index / size), color }] : [];
  });
}

const fourStarted = () =>
  fourShogi.apply(fourShogi.initialState(fourShogi.defaultSettings, 4), {
    type: "started",
    at,
    sides,
  });
const reversiStarted = () =>
  reversi.apply(reversi.initialState(reversi.defaultSettings, 2), {
    type: "started",
    at,
    black: 0,
  });
const fourReversiStarted = () =>
  fourReversi.apply(fourReversi.initialState(fourReversi.defaultSettings, 4), {
    type: "started",
    at,
    colors,
  });

test("将棋の初期配置が規則の開始局面と一致する", () => {
  const two = shogi.apply(shogi.initialState(shogi.defaultSettings, 2), {
    type: "started",
    at,
    sides: ["south", "north"],
  });
  for (const [state, diagram] of [
    [two, shogiInitial],
    [fourStarted(), fourShogiInitial],
  ] as const) {
    const board = state.board.flatMap((row, y) =>
      row.flatMap((piece, x) =>
        piece ? [{ x, y, kind: piece.kind, angle: sides.indexOf(piece.side) * 90 }] : [],
      ),
    );
    expect(diagram.toSorted(squareOrder)).toEqual(board);
  }
});

test("石の初期配置が規則の開始局面と一致する", () => {
  const two = gomoku.apply(gomoku.initialState(gomoku.defaultSettings, 2), {
    type: "started",
    at,
    black: 0,
  });
  const four = fourGomoku.apply(fourGomoku.initialState(fourGomoku.defaultSettings, 4), {
    type: "started",
    at,
    colors,
  });
  expect(seatStones(two.board, 15)).toEqual(emptyGomoku);
  expect(seatStones(four.board, 15)).toEqual(emptyGomoku);
  expect(seatStones(reversiStarted().board, 8)).toEqual(reversiInitial);
  expect(seatStones(fourReversiStarted().board, 8)).toEqual(fourReversiInitial);
});

test("リバーシの点と返した石が合法手と着手結果に一致する", () => {
  const initial = reversiStarted();
  expect(reversiMarks).toEqual(reversiLegalMoves(initial.board, 0));
  const decision = reversi.decide(initial, 0, { type: "place", ...reversiMove }, ctx);
  expect(decision.ok).toBe(true);
  if (!decision.ok) throw Error(decision.reason);
  const played = decision.events.reduce(reversi.apply, initial);
  expect(seatStones(played.board, 8)).toEqual(reversiAfter.toSorted(squareOrder));
});

test("四人リバーシの点・返した石・全滅手が規則と一致する", () => {
  const initial = fourReversiStarted();
  expect(fourReversiMarks).toEqual(fourReversiLegalMoves(initial.board, 0, [0, 1, 2, 3]));
  function play(move: { x: number; y: number }) {
    const decision = fourReversi.decide(initial, 0, { type: "place", ...move }, ctx);
    expect(decision.ok).toBe(true);
    if (!decision.ok) throw Error(decision.reason);
    return decision.events.reduce(fourReversi.apply, initial);
  }
  const mixed = play(fourReversiMove);
  const blocked = play(fourReversiOpeningMove);
  expect(seatStones(mixed.board, 8)).toEqual(fourReversiAfter.toSorted(squareOrder));
  expect(seatStones(blocked.board, 8)).toEqual(fourReversiBlocked.toSorted(squareOrder));
  expect(fourReversi.decide(blocked, 1, { type: "place", ...fourReversiForbidden }, ctx)).toEqual({
    ok: false,
    reason: "eliminates_player",
  });
});

test("南の飛車が東だけに王手をかけ、東の応手の次は南になる", () => {
  const board: FourShogiState["board"][number][number][][] = Array.from({ length: 9 }, () =>
    Array.from({ length: 9 }, () => null),
  );
  for (const [id, { x, y, kind, angle }] of checkPieces.entries()) {
    if (kind !== "king" && kind !== "rook" && kind !== "pawn") throw Error(kind);
    const square = kind === "rook" ? checkFrom : { x, y };
    board[square.y]![square.x] = { id, side: sides[angle / 90]!, kind, promoted: false };
  }
  const initial = { ...fourStarted(), board, nextPieceId: checkPieces.length };
  const decision = fourShogi.decide(
    initial,
    0,
    { type: "move", from: checkFrom, to: checkTo, promote: false },
    ctx,
  );
  expect(decision.ok).toBe(true);
  if (!decision.ok) throw Error(decision.reason);
  const checked = decision.events.reduce(fourShogi.apply, initial);
  expect(checked.turn).toBe("east");
  expect(checked.eliminations).toEqual([]);
  expect(
    checked.attackRelations
      .filter(({ reasons }) => reasons.includes("check"))
      .map(({ target }) => target),
  ).toEqual(["east"]);
  const reply = fourShogi.decide(
    checked,
    3,
    { type: "move", from: eastKing, to: { x: 8, y: 5 }, promote: false },
    ctx,
  );
  expect(reply.ok).toBe(true);
  if (!reply.ok) throw Error(reply.reason);
  expect(reply.events.reduce(fourShogi.apply, checked).turn).toBe("south");
});

test("三三・四四・長連の図の点はそれぞれ黒の禁手になる", () => {
  for (const [index, diagram] of gomokuForbidden.entries()) {
    if (diagram.type !== "gomoku") throw Error(diagram.type);
    const board = Array.from({ length: 225 }, (): number | null => null);
    for (const { x, y, color } of diagram.stones) board[y * 15 + x] = colors.indexOf(color);
    expect(forbiddenReasons(board, diagram.forbidden![0]!, 0)).toEqual([
      ["double_three", "double_four", "overline"][index],
    ]);
  }
});

// 駒の動きの図は、盤を 5×5（中心 (4, 4) から ±2）に切り抜いて見せる。
// 中心に南（先手）の駒を 1 枚だけ置き、王を切り抜きの外で、どの駒の利きにも入らない所に置いて、
// 切り抜きの中の合法な移動先が図の点と一致するかを確かめる。
const moveCenter = { x: 4, y: 4 };
const inWindow = ({ x, y }: { x: number; y: number }) =>
  Math.abs(x - moveCenter.x) <= 2 && Math.abs(y - moveCenter.y) <= 2;
const destinations = (actions: readonly { type: string; to?: { x: number; y: number } }[]) =>
  [
    ...new Map(
      actions
        .filter((action) => action.type === "move" && inWindow(action.to!))
        .map(({ to }) => [`${to!.x},${to!.y}`, to!]),
    ).values(),
  ].toSorted(squareOrder);
function diagramPiece(diagram: (typeof fourShogiMoves)[number]) {
  if (diagram.type !== "shogi") throw Error(diagram.type);
  const [piece] = diagram.pieces;
  return { piece: piece!, marks: diagram.marks!.toSorted(squareOrder) };
}

test("四人将棋の駒の動きの図の点が、規則の合法な移動先と一致する", () => {
  const kings = {
    south: { x: 2, y: 8 },
    west: { x: 0, y: 6 },
    north: { x: 6, y: 0 },
    east: { x: 8, y: 2 },
  };
  for (const diagram of fourShogiMoves) {
    const { piece, marks } = diagramPiece(diagram);
    const board: FourShogiState["board"][number][number][][] = Array.from({ length: 9 }, () =>
      Array.from({ length: 9 }, () => null),
    );
    sides.forEach((side, id) => {
      const { x, y } = kings[side];
      board[y]![x] = { id, side, kind: "king", promoted: false };
    });
    board[4]![4] = { id: 4, side: "south", kind: piece.kind as "pawn", promoted: !!piece.promoted };
    const state = { ...fourStarted(), board, nextPieceId: 5 };
    const view = fourShogi.view(state, { kind: "seat", seat: 0 });
    expect({ diagram: diagram.caption, marks: destinations(view.legalActions) }).toEqual({
      diagram: diagram.caption,
      marks,
    });
  }
});

test("将棋の駒の動きの図の点が、規則の合法な移動先と一致する", () => {
  const started = shogi.apply(shogi.initialState(shogi.defaultSettings, 2), {
    type: "started",
    at,
    sides: ["south", "north"],
  });
  for (const diagram of shogiMoves) {
    const { piece, marks } = diagramPiece(diagram);
    const board = started.board.map((row) => row.map(() => null as (typeof row)[number]));
    board[8]![2] = { id: 0, side: "south", kind: "king", promoted: false };
    board[0]![6] = { id: 1, side: "north", kind: "king", promoted: false };
    board[4]![4] = { id: 2, side: "south", kind: piece.kind as "pawn", promoted: !!piece.promoted };
    const state = { ...started, board, nextPieceId: 3 };
    const view = shogi.view(state, { kind: "seat", seat: 0 });
    expect({ diagram: diagram.caption, marks: destinations(view.legalActions) }).toEqual({
      diagram: diagram.caption,
      marks,
    });
  }
});
