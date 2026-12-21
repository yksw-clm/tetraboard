import { fixture } from "./fixture.ts";
import { fourShogi, type FourShogiState } from "../src/index.ts";
import type { GameMode } from "../src/engine/types.ts";

// CPU のテストで使う、開始した局面。
export function initial(mode: GameMode, restricted: boolean): FourShogiState {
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

// cpu-work.test.ts と同じ、合法手 304 の局面。
export function heavyCpuPosition(): FourShogiState {
  return {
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
}
