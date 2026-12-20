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
