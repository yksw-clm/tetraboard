import { describe, expect, it } from "vitest";
import { replay, type DecideContext } from "../src/index.ts";
import { janken, TIME_LIMIT_MS } from "./janken.ts";

const START = 1_000_000;
const ctxAt = (now: number): DecideContext => ({ now, random: () => 0 });

/** 開始して、出来事の列と状態を返す。対局ルームがすることを最小限にまねる。 */
function start() {
  const initial = janken.initialState(janken.defaultSettings, 2);
  const events = [...janken.setup(initial, ctxAt(START))];
  return { events, state: events.reduce(janken.apply, initial) };
}

describe("ゲームの契約（じゃんけんで確かめる）", () => {
  it("同時に操作する席を、すべて待つ", () => {
    const { state } = start();

    expect(janken.pendingSeats(state)).toEqual([0, 1]);
  });

  it("相手が出した手は、決着まで相手と観戦者に見せない", () => {
    const { state } = start();
    const decision = janken.decide(state, 0, { hand: "rock" }, ctxAt(START + 1));
    if (!decision.ok) throw new Error(decision.reason);
    const after = decision.events.reduce(janken.apply, state);

    expect(janken.view(after, { kind: "seat", seat: 0 }).hands).toEqual(["rock", null]);
    expect(janken.view(after, { kind: "seat", seat: 1 }).hands).toEqual(["hidden", null]);
    expect(janken.view(after, { kind: "spectator" }).hands).toEqual(["hidden", null]);
    expect(janken.pendingSeats(after)).toEqual([1]);
  });

  it("待っていない席の操作は断り、状態を変えない", () => {
    const { state } = start();
    const first = janken.decide(state, 0, { hand: "rock" }, ctxAt(START + 1));
    if (!first.ok) throw new Error(first.reason);
    const after = first.events.reduce(janken.apply, state);

    expect(janken.decide(after, 0, { hand: "paper" }, ctxAt(START + 2))).toEqual({
      ok: false,
      reason: "not_pending",
    });
  });

  it("全員が出したら決着し、手を全員に見せる", () => {
    const { state, events } = start();
    let current = state;
    for (const [seat, hand] of [
      [0, "rock"],
      [1, "scissors"],
    ] as const) {
      const decision = janken.decide(current, seat, { hand }, ctxAt(START + 1));
      if (!decision.ok) throw new Error(decision.reason);
      events.push(...decision.events);
      current = decision.events.reduce(janken.apply, current);
    }

    expect(janken.outcome(current)).toEqual({
      placements: [
        { seat: 0, rank: 1 },
        { seat: 1, rank: 2 },
      ],
      detail: "decided",
    });
    expect(janken.view(current, { kind: "spectator" }).hands).toEqual(["rock", "scissors"]);
    expect(janken.nextDeadline(current)).toBeNull();
  });

  it("期限を過ぎたら、出していない席を時間切れで負けにする", () => {
    const { state } = start();
    const decision = janken.decide(state, 1, { hand: "paper" }, ctxAt(START + 1));
    if (!decision.ok) throw new Error(decision.reason);
    const chosen = decision.events.reduce(janken.apply, state);
    const deadline = janken.nextDeadline(chosen);

    expect(deadline).toBe(START + TIME_LIMIT_MS);

    const after = janken
      .onDeadline(chosen, ctxAt(START + TIME_LIMIT_MS))
      .reduce(janken.apply, chosen);

    expect(janken.outcome(after)?.placements).toEqual([
      { seat: 0, rank: 2 },
      { seat: 1, rank: 1 },
    ]);
  });

  it("棋譜（設定、席の数、出来事の列）から同じ状態を再現できる", () => {
    const { state, events } = start();
    const decision = janken.decide(state, 0, { hand: "paper" }, ctxAt(START + 1));
    if (!decision.ok) throw new Error(decision.reason);
    events.push(...decision.events);
    const live = decision.events.reduce(janken.apply, state);

    const replayed = replay(janken, {
      gameId: "janken",
      rulesVersion: 1,
      settings: {},
      seatCount: 2,
      events,
    });

    expect(replayed).toEqual(live);
  });

  it("規則の版が違う棋譜は再生しない", () => {
    expect(() =>
      replay(janken, { gameId: "janken", rulesVersion: 2, settings: {}, seatCount: 2, events: [] }),
    ).toThrow("規則の版が違います");
  });

  it("CPU は見える状態だけから、正しい形の操作を選ぶ", () => {
    const { state } = start();
    const view = janken.view(state, { kind: "seat", seat: 1 });
    const action = janken.cpu?.choose(view, 1, 1, () => 0.5);

    expect(janken.parseAction(action)).toEqual({ hand: "paper" });
  });
});
