import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { readWork } from "../src/engine/work.ts";
import { sides, type Side } from "../src/engine/types.ts";
import { fourShogi, type FourShogiState } from "../src/index.ts";
import { initial } from "./cpu-helpers.ts";
import { fromEngine } from "../src/action.ts";
import { fixture, move } from "./helpers.ts";

// `{ timeout: 15_000 }` のテストは CPU が探索する。CI でほかのパッケージと CPU を取り合うと、
// 既定の 5 秒を超えうる（ADR 0054）。重いテストはファイルを分け、Vitest がファイルごとに並べて走らせる。
const { choose, levels } = fourShogi.cpu!;
const context = () => ({ now: 0, random: seededRandom(0) });

for (const mode of ["singles", "doubles"] as const) {
  for (const restricted of [true, false]) {
    test(
      `${mode} / 三人攻撃禁止 ${restricted} で CPU が決めた手数まで合法手を指す`,
      { timeout: 15_000 },
      () => {
        let state = initial(mode, restricted);
        const random = seededRandom(31);
        const includeLevel3 = mode === "singles" && !restricted;
        const playing = includeLevel3 ? ([1, 2, 3, 1] as const) : ([1, 2, 1, 2, 1, 2] as const);
        for (const level of playing) {
          const [seat] = fourShogi.pendingSeats(state);
          const view = fourShogi.view(state, { kind: "seat", seat: seat! });
          const action = choose(view, seat!, level, random);
          expect(action).not.toBeNull();
          expect(view.legalActions).toContainEqual(action);
          const decision = fourShogi.decide(state, seat!, action!, context());
          expect(decision.ok).toBe(true);
          if (decision.ok) state = decision.events.reduce(fourShogi.apply, state);
        }
      },
    );
  }
}

test(
  "レベルは弱い順で、Lv1 と Lv2 は同じ種なら同じ手、Lv1 は種により別の手を選ぶ",
  { timeout: 15_000 },
  () => {
    const view = fourShogi.view(initial("singles", true), { kind: "seat", seat: 2 });
    expect(levels).toEqual([1, 2, 3]);
    for (const level of [1, 2] as const) {
      expect(choose(view, 2, level, seededRandom(41))).toEqual(
        choose(view, 2, level, seededRandom(41)),
      );
    }
    const choices = Array.from({ length: 12 }, (_, seed) =>
      JSON.stringify(choose(view, 2, 1, seededRandom(seed))),
    );
    expect(new Set(choices).size).toBeGreaterThan(1);
  },
);

test("Lv3 は候補が少ない局面でも深く読み、同じ種なら同じ手を選ぶ", () => {
  // 隅にいる南の玉だけが動ける局面で、反復深化と乱数による選択を通す。
  const state = { ...initial("singles", false), ...fixture() };
  const view = fourShogi.view(state, { kind: "seat", seat: 2 });
  expect(view.legalActions).toHaveLength(3);
  choose(view, 2, 1, seededRandom(41));
  const rootWork = readWork();
  const chooseWithSeed = () => choose(view, 2, 3, seededRandom(41));
  const action = chooseWithSeed();
  expect(view.legalActions).toContainEqual(action);
  expect(readWork()).toBeGreaterThan(rootWork);
  expect(chooseWithSeed()).toEqual(action);
});

test("未開始、手番外、終局後は指さない", () => {
  const waiting = fourShogi.initialState(fourShogi.defaultSettings, 4);
  const started = initial("doubles", true);
  const finished = fourShogi
    .forfeit(started, 0, "left", context())
    .reduce(fourShogi.apply, started);
  expect(finished.status).toBe("finished");
  for (const level of levels) {
    for (const state of [waiting, started, finished]) {
      expect(
        choose(fourShogi.view(state, { kind: "seat", seat: 0 }), 0, level, seededRandom(1)),
      ).toBeNull();
    }
  }
});

test("合法手が一つならそれを選ぶ", () => {
  const state = {
    ...initial("singles", false),
    ...fixture({
      pieces: [
        { side: "east", kind: "rook", at: "B4" },
        { side: "west", kind: "rook", at: "D9" },
      ],
    }),
  };
  const view = fourShogi.view(state, { kind: "seat", seat: 2 });
  expect(view.legalActions).toHaveLength(1);
  for (const level of levels) {
    expect(choose(view, 2, level, seededRandom(2))).toEqual(view.legalActions[0]);
  }
});

for (const mode of ["singles", "doubles"] as const) {
  test(`${mode} で全レベルが即勝ちを選ぶ`, () => {
    const eliminated = ["west", "north"] as const satisfies readonly Side[];
    const state: FourShogiState = {
      ...initial(mode, true),
      ...fixture({
        mode,
        kings: { north: "E1" },
        pieces: [
          { side: "south", kind: "rook", at: "I5" },
          { side: "south", kind: "gold", at: "I7" },
          { side: "south", kind: "gold", at: "H8" },
        ],
        eliminations:
          mode === "singles"
            ? eliminated.map((side, index) => ({
                side,
                reason: "resigned",
                rank: 4 - index,
                group: index + 1,
              }))
            : [],
      }),
      sides,
    };
    const view = fourShogi.view(state, { kind: "seat", seat: 0 });
    expect(view.legalActions.length).toBeGreaterThan(1);
    for (const level of levels) {
      const action = choose(view, 0, level, seededRandom(12));
      expect(action).not.toBeNull();
      const decision = fourShogi.decide(state, 0, action!, context());
      if (!decision.ok) throw new Error(decision.reason);
      const after = decision.events.reduce(fourShogi.apply, state);
      expect(after.result).toMatchObject(
        mode === "singles" ? { reason: "last_player" } : { winner: "south-north" },
      );
      expect(fourShogi.outcome(after)?.placements[0]?.rank).toBe(1);
    }
  });
}

test("禁止なしなら CPU は既に 2 人が攻めている相手の飛車を取れる", () => {
  const restricted = {
    ...initial("singles", true),
    ...fixture({
      threePlayerAttackProhibited: true,
      pieces: [
        { side: "south", kind: "pawn", at: "D4" },
        { side: "west", kind: "rook", at: "D3" },
      ],
      attackRelations: (["east", "north"] as const).map((attacker) => ({
        attacker,
        target: "west",
        reasons: ["check"],
        targetPieceIds: [],
        pendingSides: sides.filter((side) => side !== attacker),
      })),
    }),
  };
  const state = { ...restricted, threePlayerAttackProhibited: false };
  const seat = fourShogi.pendingSeats(state)[0]!;
  const action = choose(fourShogi.view(state, { kind: "seat", seat }), seat, 1, seededRandom(0));
  expect(action).toEqual(fromEngine(move("D4", "D3", true)));
  expect(fourShogi.decide(restricted, seat, action!, context())).toEqual({
    ok: false,
    reason: "three_player_attack",
  });
  expect(fourShogi.decide(state, seat, action!, context()).ok).toBe(true);
});
