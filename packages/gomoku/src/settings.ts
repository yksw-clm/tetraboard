import { parseTimeControl, type TimeControl } from "@tetraboard/game-core";

export interface GomokuSettings {
  readonly forbiddenRules: boolean;
  readonly timeControl: TimeControl;
}

export const defaultSettings: GomokuSettings = {
  forbiddenRules: true,
  timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
};

export function parseSettings(input: unknown): GomokuSettings | null {
  if (typeof input !== "object" || input === null) return null;
  const settings = input as Record<string, unknown>;
  const { forbiddenRules } = settings;
  if (typeof forbiddenRules !== "boolean") return null;
  const timeControl = parseTimeControl(settings.timeControl);
  return timeControl === null ? null : { forbiddenRules, timeControl };
}
