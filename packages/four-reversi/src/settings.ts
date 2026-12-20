import { parseTimeControl, type TimeControl } from "@tetraboard/game-core";

export interface FourReversiSettings {
  readonly mode: "singles" | "doubles";
  readonly timeControl: TimeControl;
}

export const defaultSettings: FourReversiSettings = {
  mode: "singles",
  timeControl: { mainMs: 5 * 60_000, byoyomiMs: 30_000 },
};

export function parseSettings(input: unknown): FourReversiSettings | null {
  if (typeof input !== "object" || input === null) return null;
  const settings = input as Record<string, unknown>;
  const { mode } = settings;
  if (mode !== "singles" && mode !== "doubles") return null;
  const timeControl = parseTimeControl(settings.timeControl);
  return timeControl === null ? null : { mode, timeControl };
}
