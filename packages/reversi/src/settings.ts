import { parseTimeControl, type TimeControl } from "@tetraboard/game-core";

export interface ReversiSettings {
  readonly timeControl: TimeControl;
}

export const defaultSettings: ReversiSettings = {
  timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
};

export function parseSettings(input: unknown): ReversiSettings | null {
  if (typeof input !== "object" || input === null) return null;
  const settings = input as Record<string, unknown>;
  const timeControl = parseTimeControl(settings.timeControl);
  return timeControl === null ? null : { timeControl };
}
