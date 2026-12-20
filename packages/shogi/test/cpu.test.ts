import { seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import { chooseCpuAction, readSearchProgress, settings } from "../src/cpu/choose.ts";
import { SearchPosition, decode, encode } from "../src/cpu/position.ts";
import { fromEngine } from "../src/action.ts";
import { applyAction, createInitialState, getLegalActions } from "../src/engine/game.ts";
import type { Piece, PieceKind, ShogiState as EngineState, Side } from "../src/engine/types.ts";
import { shogi, type ShogiState } from "../src/index.ts";
import { readWork } from "../src/work.ts";
import { entering, position } from "./fixtures.ts";

const initial = shogi.initialState(shogi.defaultSettings, 2);
const started = shogi.apply(initial, { type: "started", at: 0, sides: ["south", "north"] });
const context = { now: 0, random: seededRandom(10) };
const levels = [1, 2, 3] as const;
const withEngine = (state: EngineState): ShogiState => ({ ...started, ...state });
const viewFor = (state: ShogiState, seat = 0) => shogi.view(state, { kind: "seat", seat });
const piece = (id: number, side: Side, kind: PieceKind): Piece => ({
  id,
  side,
  kind,
  promoted: false,
});

const blocked = [
  [3, 0, piece(4, "north", "lance")],
  [5, 0, piece(5, "north", "lance")],
  [3, 1, piece(6, "north", "pawn")],
  [5, 1, piece(7, "north", "pawn")],
] as const;
const boxed = blocked.map(([x, y, p]) => [x, 8 - y, { ...p, side: "south" }] as const);
const mate = position([
  ...blocked,
  [4, 3, piece(3, "south", "rook")],
  [4, 2, piece(8, "south", "pawn")],
]);

function snapshot(fast: SearchPosition) {
  return {
    board: fast.board.slice(),
    hands: fast.hands.slice(),
    kings: fast.kings.slice(),
    pawnFiles: fast.pawnFiles.slice(),
    turn: fast.turn,
    material: fast.material,
    hash: fast.hash,
    checkHash: fast.checkHash,
  };
}

function compare(state: EngineState) {
  assert(state.status === "playing");
  const fast = new SearchPosition(state);
  const original = snapshot(fast);
  const actions = getLegalActions(state);
  expect(fast.moves().toSorted((a, b) => a - b)).toEqual(
    actions.map((action) => encode(fromEngine(action))).toSorted((a, b) => a - b),
  );
  return { fast, original, actions };
}

function checkTransition(
  state: EngineState,
  index: number,
  data: ReturnType<typeof compare>,
): EngineState {
  assert(state.status === "playing");
  const { fast, original, actions } = data;
  const input = actions[index]!;
  const move = encode(fromEngine(input));
  expect(decode(move)).toEqual(fromEngine(input));
  const captured = fast.play(move);
  const decision = applyAction(state, state.turn, input);
  assert(decision.ok);
  const result = decision.state;
  const rebuilt = new SearchPosition({
    ...result,
    turn: state.turn === "south" ? "north" : "south",
  });
  expect(snapshot(fast)).toEqual(snapshot(rebuilt));
  fast.undo(move, captured);
  expect(snapshot(fast)).toEqual(original);
  return result;
}

// oxlint-disable-next-line vitest/expect-expect -- 比較と着手の検証は各局面で行う。
test("固定種の対局の全局面で合法手、着手、取り消しが規則と一致する", () => {
  for (const seed of [21, 41]) {
    const random = seededRandom(seed);
    let state = createInitialState();
    while (state.status === "playing") {
      const data = compare(state);
      state = checkTransition(state, Math.floor(random() * data.actions.length), data);
    }
  }
});

// oxlint-disable-next-line vitest/expect-expect -- 全着手を共通の照合関数で検証する。
test("打ち歩詰め、二歩、強制成り、ピンの局面で全候補を突き合わせる", () => {
  const dropMate = position([
    ...blocked,
    [4, 3, piece(3, "south", "rook")],
    [0, 4, piece(8, "south", "pawn")],
  ]);
  const pinned = position([
    [4, 2, piece(3, "north", "rook")],
    [4, 7, piece(4, "south", "gold")],
    [0, 2, piece(5, "south", "knight")],
    [8, 1, piece(6, "south", "lance")],
  ]);
  for (const state of [
    { ...dropMate, hands: { ...dropMate.hands, south: { ...dropMate.hands.south, pawn: 2 } } },
    pinned,
    mate,
  ]) {
    const data = compare(state);
    for (const index of data.actions.keys()) checkTransition(state, index, data);
  }
});

test.each(levels)("Lv%i は 1 手詰めと勝ちの入玉宣言を指す", (level) => {
  const state = withEngine(mate);
  const action = chooseCpuAction(viewFor(state), 0, level, seededRandom(1));
  assert(action);
  const decision = shogi.decide(state, 0, action, context);
  assert(decision.ok);
  expect(decision.events).toMatchObject([
    { type: "played", end: { winner: 0, reason: "checkmate" } },
  ]);
  expect(chooseCpuAction(viewFor(withEngine(entering())), 0, level, seededRandom(1))).toEqual({
    type: "declare",
  });
});

test.each([2, 3] as const)("Lv%i は相手の 1 手詰めを避け、大駒をただで取る", (level) => {
  const danger = withEngine(
    position([
      ...boxed,
      [4, 5, piece(3, "north", "rook")],
      [4, 6, piece(8, "north", "pawn")],
      [3, 6, piece(9, "south", "gold")],
      [8, 6, piece(10, "south", "rook")],
    ]),
  );
  const view = viewFor(danger);
  const allowsMate = (action: (typeof view.legalActions)[number]) => {
    const move = shogi.decide(danger, 0, action, context);
    assert(move.ok);
    const next = move.events.reduce(shogi.apply, danger);
    const nextView = viewFor(next, 1);
    return nextView.legalActions.some((reply) => {
      const result = shogi.decide(next, 1, reply, context);
      assert(result.ok);
      return result.events.some(
        (event) => event.type === "played" && event.end?.reason === "checkmate",
      );
    });
  };
  const risk = view.legalActions.map(allowsMate);
  expect(risk).toContain(true);
  expect(risk).toContain(false);
  const defense = chooseCpuAction(view, 0, level, seededRandom(1));
  assert(defense && (defense.type === "move" || defense.type === "drop"));
  expect(allowsMate(defense)).toBe(false);

  const gift = withEngine(
    position([
      [0, 5, piece(3, "south", "rook")],
      [0, 4, piece(4, "north", "bishop")],
    ]),
  );
  expect(chooseCpuAction(viewFor(gift), 0, level, seededRandom(1))).toEqual({
    type: "move",
    from: { x: 0, y: 5 },
    to: { x: 0, y: 4 },
    promote: false,
  });
});

const unexpectedRandom = () => {
  throw new Error("unexpected random call");
};

test("手番外、開始前、終局後、合法手なしは null、唯一の手は探索せず返す", () => {
  const ended = shogi.apply(started, { type: "forfeited", at: 0, seat: 0, reason: "resigned" });
  const view = viewFor(started);
  const loneRook = [4, 6, piece(3, "north", "rook")] as const;
  const noMoves = viewFor(withEngine(position([...boxed, loneRook])));
  const forced = viewFor(
    withEngine(position([...boxed, loneRook, [3, 6, piece(9, "south", "gold")]])),
  );
  expect(noMoves.legalActions).toHaveLength(0);
  expect(forced.legalActions).toHaveLength(1);
  for (const level of levels) {
    for (const unavailable of [viewFor(initial), viewFor(ended), noMoves]) {
      expect(chooseCpuAction(unavailable, 0, level, unexpectedRandom)).toBeNull();
    }
    expect(chooseCpuAction(view, 1, level, unexpectedRandom)).toBeNull();
    expect(chooseCpuAction(forced, 0, level, unexpectedRandom)).toEqual(forced.legalActions[0]);
    expect(readWork()).toBe(0);
    expect(readSearchProgress().shortcut).toBe("forced");
  }
});

test("同じ種では同じ手を返し、Lv1 は種で変わる", () => {
  const view = viewFor(started);
  for (const level of levels) {
    expect(chooseCpuAction(view, 0, level, seededRandom(7319))).toEqual(
      chooseCpuAction(view, 0, level, seededRandom(7319)),
    );
  }
  const drawn = Array.from({ length: 16 }, (_, index) =>
    JSON.stringify(chooseCpuAction(view, 0, 1, seededRandom((index + 1) * 10007))),
  );
  expect(new Set(drawn).size).toBeGreaterThan(1);
});

test.each([1, 2] as const)("Lv%i が固定種の対局を 8 手進められる", (level) => {
  let state = started;
  const random = seededRandom(12345);
  for (let ply = 0; ply < 8; ply++) {
    assert(state.status === "playing");
    const seat = state.turn === "south" ? 0 : 1;
    const action = chooseCpuAction(viewFor(state, seat), seat, level, random);
    assert(action);
    const result = shogi.decide(state, seat, action, context);
    assert(result.ok);
    state = result.events.reduce(shogi.apply, state);
  }
});

const held = { rook: 1, bishop: 1, gold: 2, silver: 2, knight: 2, lance: 2, pawn: 9 };
const wide = withEngine({ ...position(), hands: { south: held, north: held } });
test.each([
  { title: "初期局面", state: started, minimum: 30 },
  { title: "打つ手の多い局面", state: wide, minimum: 200 },
])("Lv3 は$title で受理される手を選ぶ", ({ state, minimum }) => {
  const view = viewFor(state);
  expect(view.legalActions.length).toBeGreaterThanOrEqual(minimum);
  const action = chooseCpuAction(view, 0, 3, seededRandom(1));
  assert(action);
  expect(shogi.decide(state, 0, action, context).ok).toBe(true);
});

test("初期局面と中盤の仕事が決定的で上限内に収まる", () => {
  let mid = started;
  const random = seededRandom(24812);
  for (let ply = 0; ply < 45; ply++) {
    assert(mid.status === "playing");
    const seat = mid.turn === "south" ? 0 : 1;
    const { legalActions } = viewFor(mid, seat);
    const decision = shogi.decide(
      mid,
      seat,
      legalActions[Math.floor(random() * legalActions.length)]!,
      context,
    );
    assert(decision.ok);
    mid = decision.events.reduce(shogi.apply, mid);
  }
  assert(mid.status === "playing");
  const midSeat = mid.turn === "south" ? 0 : 1;
  const work = levels.map((level) => {
    chooseCpuAction(viewFor(started), 0, level, seededRandom(1));
    const initialWork = readWork();
    chooseCpuAction(viewFor(mid, midSeat), midSeat, level, seededRandom(1));
    const middleWork = readWork();
    expect(Math.max(initialWork, middleWork)).toBeLessThanOrEqual(settings[level].work);
    return [initialWork, middleWork];
  });
  expect(work).toEqual([
    [7449, 5930],
    [19236, 23495],
    [451988, 569371],
  ]);
});
