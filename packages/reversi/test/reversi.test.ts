import { describe, expect, test } from "vitest";
import { replay, type ForfeitReason } from "@tetraboard/game-core";
import { reversi, type ReversiEvent, type ReversiState } from "../src/index.ts";
import { MINUTE, applyAll, board, ctx, firstRow, started, withBoard } from "./helpers.ts";

/** 受け付けられるはずの操作を当てはめる。断られたらテストを落とす。 */
function play(state: ReversiState, x: number, y: number, now = 0) {
  const seat = state.turn;
  if (seat === null) throw new Error("手番がない");
  const decision = reversi.decide(state, seat, { type: "place", x, y }, ctx(now));
  if (!decision.ok) throw new Error(`断られた: ${decision.reason}`);
  return { events: decision.events, state: applyAll(state, decision.events) };
}

/** CPU どうしで最後まで打ち、出来事の列と最後の状態を返す。 */
function selfPlay(random: () => number) {
  const initial = reversi.initialState(reversi.defaultSettings, 2);
  const events: ReversiEvent[] = [...reversi.setup(initial, ctx(0, 0))];
  let state = applyAll(initial, events);
  let now = 0;
  while (state.turn !== null) {
    const seat = state.turn;
    const action = reversi.cpu?.choose(
      reversi.view(state, { kind: "seat", seat }),
      seat,
      2,
      random,
    );
    if (!action) throw new Error("CPU が手を選ばなかった");
    now += 1_000;
    const decision = reversi.decide(state, seat, action, ctx(now));
    if (!decision.ok) throw new Error(`CPU の手が断られた: ${decision.reason}`);
    events.push(...decision.events);
    state = applyAll(state, decision.events);
  }
  return { events, state };
}

describe("開始", () => {
  test("乱数で黒の席を決め、黒の手番から始める", () => {
    const state = reversi.initialState(reversi.defaultSettings, 2);
    expect(reversi.setup(state, ctx(100, 0.2))).toEqual([{ type: "started", at: 100, black: 0 }]);
    expect(reversi.setup(state, ctx(100, 0.7))).toEqual([{ type: "started", at: 100, black: 1 }]);
  });

  test("黒は E4・D5、白は D4・E5 に置き、黒の 4 マスが打てる", () => {
    const state = applyAll(reversi.initialState(reversi.defaultSettings, 2), [
      { type: "started", at: 0, black: 1 },
    ]);
    // 黒が席 1 なので、E4・D5 が席 1（W）、D4・E5 が席 0（B）になる。
    expect(state.board).toEqual(
      board([
        "........",
        "........",
        "........",
        "...BW...",
        "...WB...",
        "........",
        "........",
        "........",
      ]),
    );
    expect(reversi.pendingSeats(state)).toEqual([1]);
    expect(reversi.view(state, { kind: "spectator" }).legalMoves).toEqual([
      { x: 3, y: 2 },
      { x: 2, y: 3 },
      { x: 5, y: 4 },
      { x: 4, y: 5 },
    ]);
  });
});

describe("着手", () => {
  test("挟んだ石を返し、相手の手番にする", () => {
    const { state, events } = play(started(), 3, 2, 5_000);
    expect(events).toEqual([{ type: "placed", at: 5_000, seat: 0, x: 3, y: 2 }]);
    expect(state.turn).toBe(1);
    expect(state.moveCount).toBe(1);
    expect(state.lastMove).toEqual({ x: 3, y: 2 });
    expect(state.board.filter((cell) => cell === 0)).toHaveLength(4);
    expect(state.board.filter((cell) => cell === 1)).toHaveLength(1);
  });

  test("状態を書き換えない", () => {
    const state = started();
    const before = structuredClone(state);
    play(state, 3, 2);
    expect(state).toEqual(before);
  });

  test.each([
    ["盤の外", -1, 0, "out_of_bounds"],
    ["盤の外", 8, 0, "out_of_bounds"],
    ["石がある", 3, 3, "occupied"],
    ["1 枚も返せない", 0, 0, "no_capture"],
  ] as const)("%s (%i, %i) は %s で断る", (_name, x, y, reason) => {
    expect(reversi.decide(started(), 0, { type: "place", x, y }, ctx(0))).toEqual({
      ok: false,
      reason,
    });
  });

  test("手番でない席の着手は断る", () => {
    expect(reversi.decide(started(), 1, { type: "place", x: 3, y: 2 }, ctx(0))).toEqual({
      ok: false,
      reason: "not_your_turn",
    });
  });

  test("相手の石を 0 枚にする手も打てる", () => {
    const { state } = play(withBoard(firstRow("BW.WB...")), 2, 0);
    expect(state.board.filter((cell) => cell === 1)).toHaveLength(0);
  });
});

describe("自動パス", () => {
  test("相手が打てなければ自動パスし、同じ席が続けて打つ", () => {
    const { state, events } = play(withBoard(firstRow("BW.BW...")), 2, 0, 1_000);
    expect(events.map((event) => event.type)).toEqual(["placed", "passed"]);
    expect(events[1]).toEqual({ type: "passed", at: 1_000, seat: 1 });
    expect(state.turn).toBe(0);
    expect(state.end).toBeNull();
    // 自動パスは着手の数に入れない。
    expect(state.moveCount).toBe(1);
  });

  test("2 人とも打てなければ、空きマスが残っていても終局する", () => {
    const { state, events } = play(withBoard(firstRow("BW......")), 2, 0);
    expect(events.map((event) => event.type)).toEqual(["placed", "passed", "passed"]);
    expect(state.end).toEqual({ reason: "all_passed" });
    expect(reversi.pendingSeats(state)).toEqual([]);
    expect(reversi.outcome(state)).toEqual({
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
      detail: { reason: "all_passed", stones: [3, 0], eliminations: [] },
    });
  });
});

describe("終局", () => {
  test("盤が埋まったら終局し、石が同数なら引分", () => {
    const full = board([
      ".WBBBBBB",
      "BBBBBBBB",
      "BBBBBBBB",
      "BBBBBBBB",
      "WWWWWWWW",
      "WWWWWWWW",
      "WWWWWWWW",
      "WWWWWWWW",
    ]);
    const { state, events } = play(withBoard(full), 0, 0);
    expect(events.map((event) => event.type)).toEqual(["placed"]);
    expect(reversi.outcome(state)).toEqual({
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 1 },
      ],
      detail: { reason: "board_full", stones: [32, 32], eliminations: [] },
    });
  });

  test("終局したあとの着手は断る", () => {
    const { state } = play(withBoard(firstRow("BW......")), 2, 0);
    expect(reversi.decide(state, 0, { type: "place", x: 3, y: 3 }, ctx(0))).toEqual({
      ok: false,
      reason: "game_finished",
    });
  });
});

describe("抜ける（投了、退室、時間切れ、切断）", () => {
  test.each<ForfeitReason>(["resigned", "left", "timeout", "disconnected"])(
    "%s で抜けた席の負け。石の数は見ない",
    (reason) => {
      const state = started();
      const events = reversi.forfeit(state, 0, reason, ctx(9_000));
      expect(events).toEqual([{ type: "forfeited", at: 9_000, seat: 0, reason }]);
      const finished = applyAll(state, events);
      expect(reversi.outcome(finished)?.placements).toEqual([
        { seat: 0, rank: 2 },
        { seat: 1, rank: 1 },
      ]);
      expect(reversi.outcome(finished)?.detail).toEqual({
        reason: "last_player",
        stones: [2, 2],
        eliminations: [{ seat: 0, reason }],
      });
      expect(reversi.nextDeadline(finished)).toBeNull();
    },
  );

  test("投了は自分の手番だけ。退室は手番でなくてもできる", () => {
    const state = started();
    expect(reversi.forfeit(state, 1, "resigned", ctx(0))).toEqual([]);
    expect(reversi.forfeit(state, 1, "left", ctx(0))).toHaveLength(1);
  });

  test("終局したあとは抜けても何も起きない", () => {
    const finished = applyAll(started(), reversi.forfeit(started(), 0, "left", ctx(0)));
    expect(reversi.forfeit(finished, 1, "left", ctx(0))).toEqual([]);
  });
});

describe("時計", () => {
  const settings = { timeControl: { mainMs: 1 * MINUTE, byoyomiMs: 10_000 } };

  test("期限は、手番の開始 + 残りの持ち時間 + 秒読み", () => {
    const state = started(settings);
    expect(reversi.nextDeadline(state)).toBe(MINUTE + 10_000);
    const { state: next } = play(state, 3, 2, 20_000);
    expect(next.clock.remainingMs).toEqual([MINUTE - 20_000, MINUTE]);
    expect(reversi.nextDeadline(next)).toBe(20_000 + MINUTE + 10_000);
  });

  test("相手の自動パスで手番が戻ったら、秒読みを数え直す", () => {
    const state = started({ timeControl: { mainMs: 0, byoyomiMs: 10_000 } });
    const { state: next } = play({ ...state, board: firstRow("BW.BW...") }, 2, 0, 8_000);
    expect(next.turn).toBe(0);
    expect(reversi.nextDeadline(next)).toBe(8_000 + 10_000);
  });

  test("期限を過ぎた着手は断る", () => {
    const state = started(settings);
    const deadline = MINUTE + 10_000;
    expect(reversi.decide(state, 0, { type: "place", x: 3, y: 2 }, ctx(deadline - 1)).ok).toBe(
      true,
    );
    expect(reversi.decide(state, 0, { type: "place", x: 3, y: 2 }, ctx(deadline))).toEqual({
      ok: false,
      reason: "time_expired",
    });
  });

  test("期限を過ぎたら、手番の席を時間切れの負けにする。早すぎる呼び出しでは何もしない", () => {
    const state = started(settings);
    const deadline = MINUTE + 10_000;
    expect(reversi.onDeadline(state, ctx(deadline - 1))).toEqual([]);
    expect(reversi.onDeadline(state, ctx(deadline))).toEqual([
      { type: "forfeited", at: deadline, seat: 0, reason: "timeout" },
    ]);
  });
});

describe("棋譜", () => {
  test("棋譜を再生すると、対局中と同じ状態になる", () => {
    const { events, state } = selfPlay(() => 0.5);
    expect(state.end).not.toBeNull();
    const record = {
      gameId: "reversi" as const,
      rulesVersion: 1,
      settings: reversi.defaultSettings,
      seatCount: 2,
      events,
    };
    expect(replay(reversi, record)).toEqual(state);
  });

  test.each<[string, ReversiEvent[]]>([
    ["手番でない席が置く", [{ type: "placed", at: 0, seat: 1, x: 3, y: 2 }]],
    ["打てないマスに置く", [{ type: "placed", at: 0, seat: 0, x: 0, y: 0 }]],
    ["打てる手があるのにパスする", [{ type: "passed", at: 0, seat: 0 }]],
    [
      "終局のあとに抜ける",
      [
        { type: "forfeited", at: 0, seat: 0, reason: "left" },
        { type: "forfeited", at: 0, seat: 1, reason: "left" },
      ],
    ],
  ])("壊れた棋譜（%s）は再生しない", (_name, events) => {
    expect(() => applyAll(started(), events)).toThrow(/規則に合いません/);
  });
});

describe("外から来た値の確認", () => {
  test("操作", () => {
    expect(reversi.parseAction({ type: "place", x: 3, y: 2 })).toEqual({
      type: "place",
      x: 3,
      y: 2,
    });
    expect(reversi.parseAction({ type: "place", x: 0.5, y: 2 })).toBeNull();
    expect(reversi.parseAction({ type: "pass" })).toBeNull();
    expect(reversi.parseAction(null)).toBeNull();
  });

  test("設定", () => {
    expect(reversi.parseSettings({ timeControl: { mainMs: 5 * MINUTE, byoyomiMs: 0 } })).toEqual({
      timeControl: { mainMs: 5 * MINUTE, byoyomiMs: 0 },
    });
    expect(reversi.parseSettings({ timeControl: { mainMs: 0, byoyomiMs: 0 } })).toBeNull();
    expect(reversi.parseSettings({})).toBeNull();
  });
});

test("開始時に席ごとの手番を記録する", () => {
  const before = reversi.initialState(reversi.defaultSettings, 2);
  expect(reversi.turnOrder?.(before)).toBeNull();
  const setup = reversi.setup(before, { now: 10, random: () => 0.75 });
  const state = setup.reduce(reversi.apply, before);
  const [seat] = reversi.pendingSeats(state);
  const order = reversi.turnOrder?.(state);
  expect(order?.[seat!]).toBe(1);
  expect(order?.toSorted()).toEqual([1, 2]);
});
