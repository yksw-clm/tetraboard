import { ratedCpu } from "./rated-cpu/index.ts";
import { sides } from "./engine/types.ts";
import { fourShogiRules, type FourShogiSettings, type FourShogiEvent } from "./rules.ts";
import { tacticsForSide, tacticMask, tactics, type TacticId } from "./tactics-table.ts";

export {
  countKnockouts,
  type FourShogiAction,
  type FourShogiEvent,
  type FourShogiOutcomeDetail,
  type FourShogiRejection,
  type FourShogiSettings,
  type FourShogiState,
  type FourShogiView,
} from "./rules.ts";

// 練習と棋譜では rules.ts を直接読み、ルーム専用の機能を読み込まない。
export const fourShogi: typeof fourShogiRules = {
  ...fourShogiRules,
  ratedCpu,
  tactics: (record) =>
    record.settings.mode === "doubles" ? null : usedTactics(record).map(tacticMask),
};

export function usedTactics(record: {
  readonly settings: FourShogiSettings;
  readonly events: readonly FourShogiEvent[];
}): TacticId[][] {
  let state = fourShogiRules.initialState(record.settings, sides.length);
  const used = sides.map(() => new Set<TacticId>());
  for (const event of record.events) {
    state = fourShogiRules.apply(state, event);
    // 確定着手の直後に、指した席の戦法だけを数えます。
    if (event.type === "played") {
      const side = state.sides![event.seat]!;
      for (const id of tacticsForSide(state, side)) used[event.seat]!.add(id);
    }
  }
  return used.map((ids) => tactics.filter(({ id }) => ids.has(id)).map(({ id }) => id));
}
