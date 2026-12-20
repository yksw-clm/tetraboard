import { defineGame } from "@tetraboard/game-core";
import { chooseCpuAction, type CpuLevel } from "./cpu/choose.ts";
import { shogiRules, type ShogiTypes } from "./rules.ts";

export type {
  ShogiAction,
  ShogiEvent,
  ShogiOutcomeDetail,
  ShogiRejection,
  ShogiState,
  ShogiView,
} from "./rules.ts";

export const shogi = defineGame<ShogiTypes<CpuLevel>, "shogi">({
  ...shogiRules,
  cpu: { levels: [1, 2, 3], choose: chooseCpuAction },
});
