import { seededRandom } from "@tetraboard/game-core";
import { expect, test } from "vitest";
import { readWork } from "../src/engine/work.ts";
import { sides, type GameMode, type Side } from "../src/engine/types.ts";
import { fourShogi, type FourShogiState } from "../src/index.ts";
import { fixture } from "./helpers.ts";

const { choose, levels } = fourShogi.cpu!;
const context = () => ({ now: 0, random: seededRandom(0) });

function initial(mode: GameMode, restricted: boolean): FourShogiState {
  const state = fourShogi.initialState(
    {
      ...fourShogi.defaultSettings,
      mode,
      threePlayerAttackProhibited: restricted,
    },
    4,
  );
  // 南を席 0 に置かず、view の割り当てから席を引くことも確かめる。
  return fourShogi.apply(state, {
    type: "started",
    at: 0,
    sides: ["west", "east", "south", "north"],
  });
}

for (const mode of ["singles", "doubles"] as const) {
  for (const restricted of [true, false]) {
    test(
      `${mode} / 三人攻撃禁止 ${restricted} で Lv1 と Lv2 が決めた手数まで合法手を指す`,
      { timeout: 60_000 },
      () => {
        let state = initial(mode, restricted);
        const random = seededRandom(31);
        // 続けて指すのは軽い Lv1 と Lv2 だけにする。Lv3 の合法手は決めた局面のテストで確かめ、
        // Lv3 で続けて指す対局は CI の外の `bench match` で回す（ADR 0054）。
        const playing = [1, 2] as const;
        for (let ply = 0; ply < 6 && state.status === "playing"; ply++) {
          const [seat] = fourShogi.pendingSeats(state);
          const level = playing[ply % playing.length]!;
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

test("レベルは弱い順で、同じ種なら同じ手、Lv1 は種により別の手を選ぶ", { timeout: 60_000 }, () => {
  const view = fourShogi.view(initial("singles", true), { kind: "seat", seat: 2 });
  expect(levels).toEqual([1, 2, 3]);
  for (const level of levels) {
    expect(choose(view, 2, level, seededRandom(41))).toEqual(
      choose(view, 2, level, seededRandom(41)),
    );
  }
  const choices = Array.from({ length: 12 }, (_, seed) =>
    JSON.stringify(choose(view, 2, 1, seededRandom(seed))),
  );
  expect(new Set(choices).size).toBeGreaterThan(1);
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

test(
  "根が仕事の上限を超える局面でも、全候補を読み、次の深さへ進まない",
  { timeout: 60_000 },
  () => {
    const state = {
      ...initial("singles", true),
      ...fixture({
        threePlayerAttackProhibited: true,
        attackRelations: (["south", "east"] as const).map((attacker) => ({
          attacker,
          target: "north",
          reasons: ["check"],
          targetPieceIds: [],
          pendingSides: ["west", "north"],
        })),
        hands: {
          south: { rook: 1, silver: 1, gold: 1, pawn: 1 },
          west: { rook: 1, silver: 1, gold: 1, pawn: 1 },
        },
      }),
    };
    const view = fourShogi.view(state, { kind: "seat", seat: 2 });
    expect(view.legalActions.length).toBeGreaterThan(200);
    choose(view, 2, 1, seededRandom(0));
    const rootWork = readWork();
    for (const [level, limit] of [
      [2, 150_000],
      [3, 400_000],
    ] as const) {
      expect(view.legalActions).toContainEqual(choose(view, 2, level, seededRandom(0)));
      const deeperWork = readWork() - rootWork;
      expect(deeperWork).toBeGreaterThanOrEqual(0);
      expect(deeperWork).toBeLessThanOrEqual(Math.max(0, limit - rootWork));
    }
    expect(rootWork).toBeGreaterThan(150_000);
    // 仕事の数は判定の部分の呼び出し回数で決まる。変わったら CI の外で強さと時間を測り直す（ADR 0013 の決定 9）。
    expect(rootWork).toBe(1_061_552);
  },
);

test("根が軽いときは読みを進めても上限を超えず、合法手を選ぶ", { timeout: 60_000 }, () => {
  const view = fourShogi.view(initial("singles", true), { kind: "seat", seat: 2 });
  choose(view, 2, 1, seededRandom(0));
  const rootWork = readWork();
  for (const [level, limit] of [
    [2, 150_000],
    [3, 400_000],
  ] as const) {
    expect(view.legalActions).toContainEqual(choose(view, 2, level, seededRandom(0)));
    expect(readWork()).toBeGreaterThan(rootWork);
    expect(readWork()).toBeLessThanOrEqual(limit);
  }
});

test("決めた局面で使う仕事の数は変わらない", { timeout: 60_000 }, () => {
  // 判定の部分を変えて数が動いたら、値を直すだけでなく、CI の外で強さと時間を測り直す（ADR 0013 の決定 9）。
  const view = fourShogi.view(initial("singles", true), { kind: "seat", seat: 2 });
  const used = levels.map((level) => {
    choose(view, 2, level, seededRandom(0));
    return readWork();
  });
  expect(used).toEqual([259, 2_383, 203_151]);
});
