import { assert, expect, test } from "vitest";
import { applyAction } from "../src/engine/game.ts";
import { sides, type Piece } from "../src/engine/types.ts";
import {
  currentTactics,
  tactics,
  tacticsVersion,
  tacticMask,
  tacticIdsInMask,
  usedTactics,
  type TacticId,
} from "../src/tactics.ts";
import {
  fourShogi,
  type FourShogiEvent,
  type FourShogiState,
  type PieceKind,
  type Position,
  type Side,
} from "../src/index.ts";
import { position } from "./fixture.ts";

// 旧版の完成図と最後の一手を、判定に使う表とは別に置きます。
const cases = [
  {
    id: "tenshukaku",
    name: "天守閣玉",
    before: "F8",
    pieces: {
      king: ["E7"],
      rook: ["E8"],
      gold: ["D9", "F9"],
      silver: ["C9", "G9"],
      pawn: ["D7", "E6", "F7"],
    },
  },
  {
    id: "right-king",
    name: "右玉",
    before: "H8",
    pieces: {
      king: ["I9"],
      rook: ["E8"],
      gold: ["D9", "H9"],
      silver: ["C9", "I8"],
      pawn: ["D8", "E7", "F7"],
    },
  },
  {
    id: "e-shape",
    name: "エの字",
    before: "F8",
    pieces: {
      king: ["E9"],
      rook: ["E8"],
      gold: ["D9", "F9"],
      silver: ["C9", "G9"],
      pawn: ["D7", "E7", "F7"],
    },
  },
  {
    id: "riggtosfar",
    name: "リッグトスファー",
    before: "F8",
    pieces: {
      king: ["E8"],
      rook: ["F9"],
      gold: ["D9", "G8"],
      silver: ["D8", "G9"],
      pawn: ["D7", "E7", "F6"],
    },
  },
  {
    id: "floating-rook",
    name: "浮き飛車",
    before: "E8",
    pieces: {
      king: ["F8"],
      rook: ["E7"],
      gold: ["C8", "F9"],
      silver: ["C9", "G9"],
      pawn: ["D8", "E6", "F7"],
    },
  },
  {
    id: "tenshukaku-subway",
    name: "天守閣地下鉄",
    before: "F8",
    pieces: {
      king: ["E7"],
      rook: ["E9"],
      gold: ["D9", "G8"],
      silver: ["C9", "G9"],
      pawn: ["D7", "E6", "F7"],
    },
  },
  {
    id: "tenshukaku-ship",
    name: "天守閣シップ",
    before: "F8",
    pieces: {
      king: ["E7"],
      rook: ["E8"],
      gold: ["E9", "F9"],
      silver: ["D8", "G9"],
      pawn: ["D7", "E6", "F7"],
    },
  },
  {
    id: "batto-silver",
    name: "抜刀銀",
    before: "F8",
    pieces: {
      king: ["E7"],
      rook: ["E8"],
      gold: ["D9", "F9"],
      silver: ["C9", "D8"],
      pawn: ["D7", "E6", "F7"],
    },
  },
  {
    id: "lower-gold",
    name: "地下鉄飛車・下段金寄せ",
    before: "E8",
    pieces: {
      king: ["F8"],
      rook: ["E9"],
      gold: ["F9", "G8"],
      silver: ["C9", "G9"],
      pawn: ["D8", "E7", "F7"],
    },
  },
  {
    id: "yuzuu-muge",
    name: "地下鉄飛車・融通無碍",
    before: "F8",
    pieces: {
      king: ["F9"],
      rook: ["E9"],
      gold: ["C8", "H8"],
      silver: ["D8", "G9"],
      pawn: ["D7", "E6", "F7"],
    },
  },
  {
    id: "one-watch-rook",
    name: "１見飛車",
    before: "F8",
    pieces: {
      king: ["E9"],
      rook: ["A8"],
      gold: ["D9", "F9"],
      silver: ["C9", "G9"],
      pawn: ["D7", "E7", "F7"],
    },
  },
  {
    id: "king-58",
    name: "５八玉型",
    before: "F8",
    pieces: {
      king: ["E8"],
      rook: ["E9"],
      gold: ["D9", "F9"],
      silver: ["C9", "G9"],
      pawn: ["D8", "E7", "F7"],
    },
  },
  {
    id: "teni-muho",
    name: "天衣無縫",
    before: "F8",
    pieces: {
      king: ["E9"],
      rook: ["E8"],
      gold: ["D9", "G9"],
      silver: ["C9", "H9"],
      pawn: ["D7", "E7", "F7"],
    },
  },
  {
    id: "tempo-riggtosfar",
    name: "１手得リッグトスファー",
    before: "E9",
    pieces: {
      king: ["E8"],
      rook: ["F8"],
      gold: ["D9", "G8"],
      silver: ["C9", "G9"],
      pawn: ["D8", "E7", "F6"],
    },
  },
  {
    id: "silver-28-quick-attack",
    name: "２八銀早仕掛け",
    before: "F8",
    pieces: {
      king: ["F9"],
      rook: ["E8"],
      gold: ["D9", "G8"],
      silver: ["C9", "H8"],
      pawn: ["D8", "E7", "F7"],
    },
  },
  {
    id: "five",
    name: "ファイブ",
    before: "F8",
    pieces: {
      king: ["E9"],
      rook: [],
      gold: ["D9", "F9"],
      silver: ["C9", "E8", "G9"],
      pawn: ["D7", "E6", "F7"],
    },
  },
] as const;

const settings = fourShogi.defaultSettings;
const assigned = ["north", "east", "south", "west"] as const;
const empty = [[], [], [], []];
const started = { type: "started", at: 0, sides: assigned } as const;
const initial = fourShogi.initialState(settings, 4);
const start = fourShogi.apply(initial, started);

function rotated(square: string, side: Side): Position {
  let { x, y } = position(square);
  for (let turn = 0; turn < sides.indexOf(side); turn++) [x, y] = [8 - y, x];
  return { x, y };
}

function makePosition(example: (typeof cases)[number], side: Side, complete = true) {
  const board = start.board.map((row) =>
    row.map((piece) => (piece?.kind === "king" && piece.side !== side ? piece : null)),
  );
  let nextPieceId = start.nextPieceId;
  for (const [kind, squares] of Object.entries(example.pieces)) {
    for (const square of squares) {
      const { x, y } = rotated(!complete && kind === "king" ? example.before : square, side);
      board[y]![x] = { id: nextPieceId++, kind: kind as PieceKind, side, promoted: false };
    }
  }
  return { ...start, board, status: "playing" as const, result: null, turn: side, nextPieceId };
}

function onlyAt(seat: number, id: TacticId): TacticId[][] {
  return assigned.map((_, index) => (index === seat ? [id] : []));
}

for (const example of cases) {
  for (const side of sides) {
    test(`${example.name}・${side}は最後の一手で成立する`, () => {
      const before = makePosition(example, side, false);
      expect(currentTactics(before)).toEqual(empty);
      const result = applyAction(before, side, {
        type: "movePiece",
        from: rotated(example.before, side),
        to: rotated(example.pieces.king[0], side),
        promote: false,
      });
      assert(result.ok, result.ok ? undefined : result.reason);
      expect(currentTactics({ ...before, ...result.state })).toEqual(
        onlyAt(assigned.indexOf(side), example.id),
      );
    });
  }

  test(`${example.name}は指定の9枚だけを照合する`, () => {
    const state = makePosition(example, "south");
    const required = state.board.flatMap((row, y) =>
      row.flatMap((piece, x) => (piece?.side === "south" ? [{ piece, x, y }] : [])),
    );
    for (const { piece, x, y } of required) {
      const otherKind = piece.kind === "pawn" ? "gold" : "pawn";
      const replacements: (Piece | null)[] = [
        null,
        { ...piece, side: "north" },
        { ...piece, kind: otherKind },
        { ...piece, promoted: true },
      ];
      const board = state.board.map((row) => [...row]);
      for (const replacement of replacements) {
        board[y]![x] = replacement;
        expect(currentTactics({ ...state, board })).toEqual(empty);
      }
      board[y]![x] = null;
      board[0]![0] = piece;
      expect(currentTactics({ ...state, board })).toEqual(empty);
    }

    const shifted = Array.from({ length: 9 }, () => Array<Piece | null>(9).fill(null));
    const dx = required.some(({ x }) => x === 8) ? -1 : 1;
    for (const { piece, x, y } of required) shifted[y]![x + dx] = piece;
    expect(currentTactics({ ...state, board: shifted })).toEqual(empty);
    // 左右対称な並びは、反転しても同じ盤になる。
    const symmetric = ["tenshukaku", "e-shape", "five"].includes(example.id);
    const reflected = state.board.map((row) => row.toReversed());
    expect(currentTactics({ ...state, board: reflected })).toEqual(
      symmetric ? onlyAt(2, example.id) : empty,
    );

    const board = state.board.map((row) =>
      row.map((piece) => piece && { ...piece, id: piece.id + 100 }),
    );
    board[4]![4] = { id: 1000, side: "east", kind: "rook", promoted: true };
    board[2]![2] = { id: 1001, side: "south", kind: "rook", promoted: true };
    const extra = {
      ...state,
      board,
      hands: { ...state.hands, south: { pawn: 5, silver: 2, gold: 2, rook: 1 } },
    };
    expect(currentTactics(extra)).toEqual(onlyAt(2, example.id));
  });
}

test("初期局面、開始前、脱落した席には戦法がない", () => {
  expect(currentTactics(start)).toEqual(empty);
  const complete = makePosition(cases[0], "south");
  expect(currentTactics({ ...complete, sides: null })).toEqual(empty);
  expect(
    currentTactics({
      ...complete,
      eliminations: [{ side: "south", reason: "resigned", rank: 4, group: 1 }],
    }),
  ).toEqual(empty);
});

function playRound(
  state: FourShogiState,
  events: FourShogiEvent[],
  from: string,
  to: string,
): FourShogiState {
  for (const side of sides) {
    const result = fourShogi.decide(
      state,
      assigned.indexOf(side),
      { type: "move", from: rotated(from, side), to: rotated(to, side), promote: false },
      { now: events.length, random: () => 0 },
    );
    assert(result.ok, result.ok ? undefined : result.reason);
    for (const event of result.events) {
      events.push(event);
      state = fourShogi.apply(state, event);
    }
  }
  return state;
}

test("棋譜で各席の戦法が崩れても、成立した戦法を表の順で返す", () => {
  const events: FourShogiEvent[] = [started];
  let state = playRound(start, events, "D8", "D7");
  state = playRound(state, events, "F8", "F7");
  expect(currentTactics(fourShogi.view(state, { kind: "spectator" }))).toEqual(
    assigned.map(() => ["e-shape"]),
  );

  state = playRound(state, events, "E9", "F8");
  expect(currentTactics(state)).toEqual(empty);
  state = playRound(state, events, "F8", "E9");
  expect(currentTactics(state)).toEqual(assigned.map(() => ["e-shape"]));

  state = playRound(state, events, "E7", "E6");
  expect(currentTactics(state)).toEqual(empty);

  state = playRound(state, events, "E9", "F8");
  state = playRound(state, events, "F8", "E7");
  const current = currentTactics(state);
  expect(current).toEqual(assigned.map(() => ["tenshukaku"]));
  current[0]!.pop();
  expect(currentTactics(state)).toEqual(assigned.map(() => ["tenshukaku"]));

  const record = { settings, events };
  const expected = assigned.map(() => ["tenshukaku", "e-shape"]);
  const used = usedTactics(record);
  expect(used).toEqual(expected);
  expect(fourShogi.tactics?.(record)).toEqual(used.map(tacticMask));
  expect(fourShogi.tactics?.({ ...record, settings: { ...settings, mode: "doubles" } })).toBeNull();
  used[0]!.pop();
  expect(usedTactics(record)).toEqual(expected);
});

test("投了した席にも、それまでに成立した戦法が残る", () => {
  const events: FourShogiEvent[] = [started];
  let state = playRound(start, events, "D8", "D7");
  state = playRound(state, events, "F8", "F7");
  const forfeits = fourShogi.forfeit(state, 2, "resigned", { now: events.length, random: () => 0 });
  expect(forfeits).toMatchObject([{ type: "forfeited", seat: 2 }]);
  for (const event of forfeits) state = fourShogi.apply(state, event);
  expect(currentTactics(state)).toEqual([["e-shape"], ["e-shape"], [], ["e-shape"]]);
  expect(usedTactics({ settings, events: [...events, ...forfeits] })).toEqual(
    assigned.map(() => ["e-shape"]),
  );
});

test("公開する16戦法のID、名前、順番、駒の枚数を保つ", () => {
  expect(tacticsVersion).toBe(1);
  expect(tactics.map(({ id, name }) => ({ id, name }))).toEqual(
    cases.map(({ id, name }) => ({ id, name })),
  );
  expect(new Set(tactics.map(({ id }) => id)).size).toBe(16);
  for (const { pieces } of tactics) expect(pieces).toHaveLength(9);
});

test("戦法の表の順にビットを割り当て、表の順で戻す", () => {
  for (const [bit, { id }] of tactics.entries()) {
    expect(tacticMask([id])).toBe(2 ** bit);
    expect(tacticIdsInMask(2 ** bit)).toEqual([id]);
  }
  const ids = tactics.map(({ id }) => id);
  expect(tacticIdsInMask(tacticMask(ids.toReversed()))).toEqual(ids);
  expect(tacticIdsInMask(tacticMask([]))).toEqual([]);
});
