import { parseTimeControl, type TimeControl } from "@tetraboard/game-core";
import type { GameMode } from "./engine/types.ts";

export interface FourShogiSettings {
  readonly mode: GameMode;
  readonly threePlayerAttackProhibited: boolean;
  readonly timeControl: TimeControl;
}

export const defaultSettings: FourShogiSettings = {
  mode: "singles",
  threePlayerAttackProhibited: true,
  timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
};

export function parseSettings(input: unknown): FourShogiSettings | null {
  if (typeof input !== "object" || input === null) return null;
  const settings = input as Record<string, unknown>;
  const { mode, threePlayerAttackProhibited } = settings;
  if (
    (mode !== "singles" && mode !== "doubles") ||
    typeof threePlayerAttackProhibited !== "boolean"
  )
    return null;
  const timeControl = parseTimeControl(settings.timeControl);
  return timeControl === null ? null : { mode, threePlayerAttackProhibited, timeControl };
}
