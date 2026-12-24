import { ratedCandidates, ratedCpu } from "@tetraboard/four-shogi/rated-cpu";
import { ratedCpuProblems, seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { chooseWithConfig } from "../src/cpu/choose.ts";
import { isInCheck } from "../src/engine/board.ts";
import { sides } from "../src/engine/types.ts";
import { readWork } from "../src/engine/work.ts";
import { fourShogi, type FourShogiView } from "../src/index.ts";
import { ratedCpuNames } from "../src/rated-cpu/names.ts";
import { ratedCpuRatings } from "../src/rated-cpu/ratings.ts";
import { initial } from "./cpu-helpers.ts";
import { fixture } from "./helpers.ts";

const { choose, tiers } = ratedCpu;
const context = () => ({ now: 0, random: seededRandom(0) });
const viewer = (seat: number) => ({ kind: "seat" as const, seat });
const candidates = ["A", "B", "C", "D"] as const;

test("レート戦の段の表が正しく、未知の ID は例外になる", () => {
  expect(ratedCpuProblems({ ...fourShogi, ratedCpu })).toEqual([]);
  const view = fourShogi.view(initial("singles", true), viewer(2));
  expect(() => choose(view, 2, "four-shogi-rated-1-v2", seededRandom(0))).toThrow(Error);
});

test("レート戦の段のすべての ID に名前と基準のレートがある", () => {
  for (const { id, rating } of tiers) {
    expect(ratedCpuNames[id]).toBeTruthy();
    expect(ratedCpuRatings[id]).toBeTypeOf("number");
    expect(ratedCpuRatings[id]).toBe(rating);
  }
});

function select(view: FourShogiView, seat: number, candidate: (typeof candidates)[number]) {
  const index = candidates.indexOf(candidate);
  return choose(view, seat, tiers[index]!.id, seededRandom(0));
}

// 値が動いたら、強さと時間を bench で測り直す（ADR 0064 の決定 3）。
test.each([
  ["A", 5, 259],
  ["B", 5, 259],
] as const)("%s の初期局面の着手と仕事が変わらない", (candidate, x, work) => {
  const view = fourShogi.view(initial("singles", true), viewer(2));
  const action = select(view, 2, candidate);
  expect(action).toEqual({ type: "move", from: { x, y: 7 }, to: { x, y: 6 }, promote: false });
  expect(view.legalActions).toContainEqual(action);
  expect(readWork()).toBe(work);
  expect(readWork()).toBeLessThanOrEqual(ratedCandidates[candidate].work);
  expect(readWork() > 259).toBe(ratedCandidates[candidate].shape !== "shallow");
});

test.each(["A", "B"] as const)("%s は同じ種で同じ手を選ぶ", (candidate) => {
  const view = fourShogi.view(initial("singles", true), viewer(2));
  expect(select(view, 2, candidate)).toEqual(select(view, 2, candidate));
});

test.each(["A", "B"] as const)("%s は打ちで王手をかけられる局面で合法手を選ぶ", (candidate) => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [
        { side: "south", kind: "rook", at: "E7" },
        { side: "south", kind: "gold", at: "B8" },
        { side: "east", kind: "rook", at: "E1" },
        { side: "north", kind: "silver", at: "H2" },
        { side: "west", kind: "silver", at: "B2" },
      ],
      hands: { south: { gold: 1, pawn: 1 }, east: { gold: 1 }, west: { pawn: 1 } },
    }),
    sides,
  };
  const view = fourShogi.view(state, viewer(0));
  const hasCheckingDrop = view.legalActions.some((action) => {
    if (action.type !== "drop") return false;
    const result = fourShogi.decide(state, 0, action, context());
    if (!result.ok) throw new Error(result.reason);
    const after = result.events.reduce(fourShogi.apply, state);
    return sides.some((side) => side !== "south" && isInCheck(after, side));
  });
  expect(hasCheckingDrop).toBe(true);
  expect(view.legalActions).toContainEqual(select(view, 0, candidate));
  const work = readWork();
  const config = ratedCandidates[candidate];
  expect(work).toBeLessThanOrEqual(config.work);
  select(view, 0, "A");
  expect(work > readWork()).toBe(config.shape !== "shallow");
  chooseWithConfig(view, 0, { ...config, extendCheck: false }, seededRandom(0));
  expect(work !== readWork()).toBe(config.extendCheck);
});

test("開始前・手番外・終局後は指さず、合法手が一つならそれを選ぶ", () => {
  const waiting = fourShogi.initialState(fourShogi.defaultSettings, 4);
  const started = initial("doubles", true);
  const finished = fourShogi
    .forfeit(started, 0, "left", context())
    .reduce(fourShogi.apply, started);
  expect(finished.status).toBe("finished");
  const single = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [
        { side: "east", kind: "rook", at: "B4" },
        { side: "west", kind: "rook", at: "D9" },
      ],
    }),
  };
  const view = fourShogi.view(single, viewer(2));
  expect(view.legalActions).toHaveLength(1);
  for (const candidate of candidates) {
    for (const state of [waiting, started, finished])
      expect(select(fourShogi.view(state, viewer(0)), 0, candidate)).toBeNull();
    expect(select(view, 2, candidate)).toEqual(view.legalActions[0]);
  }
});

test("どの段も即勝ちを選ぶ", () => {
  const state = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      kings: { north: "E1" },
      pieces: [
        { side: "south", kind: "rook", at: "I5" },
        { side: "south", kind: "gold", at: "I7" },
        { side: "south", kind: "gold", at: "H8" },
      ],
      eliminations: (["west", "north"] as const).map((side, index) => ({
        side,
        reason: "resigned",
        rank: 4 - index,
        group: index + 1,
      })),
    }),
    sides,
  };
  const view = fourShogi.view(state, viewer(0));
  expect(view.legalActions.length).toBeGreaterThan(1);
  for (const candidate of candidates) {
    const action = select(view, 0, candidate);
    const result = fourShogi.decide(state, 0, action!, context());
    if (!result.ok) throw new Error(result.reason);
    const after = result.events.reduce(fourShogi.apply, state);
    expect(after.result).toMatchObject({ reason: "last_player" });
    expect(fourShogi.outcome(after)?.placements).toContainEqual({ seat: 0, rank: 1 });
  }
});

test("自分の一手だけを読む段で 1 局を 12 手まで指す", () => {
  let state = initial("singles", true);
  const random = seededRandom(31);
  for (let ply = 0; ply < 12; ply++) {
    const [seat] = fourShogi.pendingSeats(state);
    const view = fourShogi.view(state, viewer(seat!));
    const action =
      ply % 2 === 0
        ? choose(view, seat!, tiers[0]!.id, random)
        : choose(view, seat!, tiers[1]!.id, random);
    expect(view.legalActions).toContainEqual(action);
    const decision = fourShogi.decide(state, seat!, action!, context());
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(fourShogi.apply, state);
  }
  expect(state.moveNumber).toBe(12);
});

test("三人攻撃禁止なしでも段 1 と段 2 が続けて合法手を指す", () => {
  let state = initial("singles", false);
  for (const candidate of ["A", "B", "A", "B"] as const) {
    const [seat] = fourShogi.pendingSeats(state);
    const action = select(fourShogi.view(state, viewer(seat!)), seat!, candidate);
    expect(action).not.toBeNull();
    const decision = fourShogi.decide(state, seat!, action!, context());
    if (!decision.ok) throw new Error(decision.reason);
    state = decision.events.reduce(fourShogi.apply, state);
  }
});
