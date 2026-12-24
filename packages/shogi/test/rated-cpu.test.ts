import { ratedCpuProblems, seededRandom } from "@tetraboard/game-core";
import { assert, expect, test } from "vitest";
import { encode, SearchPosition } from "../src/cpu/position.ts";
import { shogi, type ShogiEvent, type ShogiView } from "../src/index.ts";
import { bookMove } from "../src/rated-cpu/book.ts";
import { chooseRated } from "../src/rated-cpu/choose.ts";
import {
  chooseRatedCandidate,
  evaluate,
  ratedCandidates,
  ratedCpu,
  type RatedCandidate,
} from "../src/rated-cpu/index.ts";
import { ratedCpuNames } from "../src/rated-cpu/names.ts";
import { ratedCpuRatings } from "../src/rated-cpu/ratings.ts";
import { readWork } from "../src/work.ts";
import cpu4 from "./fixtures/cpu-4.json";

const initial = shogi.initialState(shogi.defaultSettings, 2);
const events = cpu4.record.events as ShogiEvent[];
const at = (ply: number) =>
  shogi.view(events.slice(0, ply + 1).reduce(shogi.apply, initial), { kind: "spectator" });
const seatFor = (view: ShogiView) => (view.turn === "south" ? 0 : 1);

test("レート戦の 5 段には名前と基準の値があり、ゲームの定義は探索を持たない", () => {
  expect(shogi).not.toHaveProperty("ratedCpu");
  expect(ratedCpuProblems({ ...shogi, ratedCpu })).toEqual([]);
  expect(ratedCpu.tiers).toHaveLength(5);
  for (const { id, rating } of ratedCpu.tiers) {
    expect(ratedCpuNames[id]).toMatch(/\S/);
    expect(rating).toBe(ratedCpuRatings[id]);
  }
});

const candidates = Object.keys(ratedCandidates) as RatedCandidate[];
const tiers = ratedCpu.tiers.map(({ id }, index) => ({ id, candidate: candidates[index]! }));

test.each(tiers)(
  "$id は初期・中盤・終盤で合法な手を返し、同じ種で再現する",
  { timeout: 15_000 },
  ({ id, candidate }) => {
    for (const ply of [0, 40, events.length - 2]) {
      const view = at(ply);
      const seat = seatFor(view);
      const action = ratedCpu.choose(view, seat, id, seededRandom(130));
      expect(view.legalActions).toContainEqual(action);
      expect(ratedCpu.choose(view, seat, id, seededRandom(130))).toEqual(action);
      const replay = chooseRatedCandidate(view, seat, candidate, seededRandom(130));
      expect(replay.action).toEqual(action);
      expect(replay.work > ratedCandidates[candidate].work && replay.depth !== 1).toBe(false);
    }
  },
);

function openingMoves(view: ShogiView): Set<number> {
  assert(view.status === "playing");
  const position = new SearchPosition(view);
  const legal = new Set(view.legalActions.map(encode));
  const selected = new Set<number>();
  for (let seed = 0; seed < 32; seed++) {
    const choice = chooseRatedCandidate(view, seatFor(view), "E", seededRandom(seed));
    const { action, work, depth } = choice;
    assert(action?.type === "move" || action?.type === "drop");
    const move = encode(action);
    expect(move).toBe(bookMove(position.hash, position.checkHash, legal, seededRandom(seed)));
    expect({ work, depth }).toEqual({ work: 0, depth: 0 });
    selected.add(move);
  }
  return selected;
}

test("E は初手で定跡を使い、次の局面は種に応じて定跡の手を選ぶ", () => {
  expect(openingMoves(at(0)).size).toBeGreaterThanOrEqual(1);
  expect(openingMoves(at(1)).size).toBeGreaterThanOrEqual(2);
});

test("他に合法な手があるときは千日手で負ける手を選ばない", () => {
  const view = at(0);
  const seat = seatFor(view);
  const action = view.legalActions[0]!;
  expect(view.legalActions.length).toBeGreaterThan(1);
  const repeated: ShogiView = { ...view, repetitionActions: [{ action, outcome: "loss" }] };
  for (const { id } of ratedCpu.tiers) {
    const chosen = ratedCpu.choose(repeated, seat, id, seededRandom(130));
    expect(view.legalActions).toContainEqual(chosen);
    expect(chosen).not.toEqual(action);
  }
});

test("仕事が尽きると直前の深さまでの結果を返す", () => {
  const view = at(40);
  const seat = seatFor(view);
  const first = chooseRated(
    view,
    seat,
    { ...ratedCandidates.E, depth: 1 },
    evaluate,
    seededRandom(130),
  );
  const budget = first.work + 2500;
  const choice = chooseRated(
    view,
    seat,
    { ...ratedCandidates.E, work: budget },
    evaluate,
    seededRandom(130),
  );
  expect(choice.action).toEqual(first.action);
  expect(choice.depth).toBe(1);
  expect(choice.work).toBe(readWork());
  expect(choice.work).toBeGreaterThan(budget * 0.9);
  expect(choice.work).toBeLessThanOrEqual(budget);
});

test("仕事の上限が 1 でも初段を読み切り、千日手で負ける手を避ける", () => {
  const view = at(0);
  const seat = seatFor(view);
  const loss = view.legalActions[0]!;
  const repeated: ShogiView = { ...view, repetitionActions: [{ action: loss, outcome: "loss" }] };
  const first = chooseRated(repeated, seat, { ...ratedCandidates.E, depth: 1 }, evaluate, () => 0);
  const limited = chooseRated(repeated, seat, { ...ratedCandidates.E, work: 1 }, evaluate, () => 0);

  expect(view.legalActions).toContainEqual(limited.action);
  expect(limited.action).not.toEqual(loss);
  expect(limited.depth).toBe(1);
  expect(limited.action).toEqual(first.action);
  expect(limited.work).toBeGreaterThan(1);
});
