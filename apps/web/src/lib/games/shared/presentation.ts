import type { ForfeitReason, TimeControl } from "@tetraboard/game-core";
import { modeLabels, type Mode } from "./mode";
import { timeOptionLabel } from "./time-control";

const cpuNames = { 1: "やさしい", 2: "ふつう", 3: "つよい" };

export function cpuOptions(levels: readonly (keyof typeof cpuNames)[]) {
  return levels.map((level) => ({ level, label: cpuNames[level] }));
}

export const forfeitCopy = {
  resigned: { label: "投了", message: "投了しました" },
  left: { label: "退出", message: "退出しました" },
  timeout: { label: "時間切れ", message: "時間切れになりました" },
  disconnected: { label: "切断", message: "接続が切れました" },
} satisfies Record<ForfeitReason, { label: string; message: string }>;

type MatchSettings = {
  readonly mode: Mode;
  readonly timeControl: TimeControl;
};

export function resolveMatchSettings(
  settings: unknown,
  rules: {
    readonly parseSettings: (input: unknown) => MatchSettings | null;
    readonly defaultSettings: MatchSettings;
  },
  view: {
    readonly mode: MatchSettings["mode"];
    readonly clock: { timeControl: TimeControl };
  } | null,
): MatchSettings {
  const parsed = rules.parseSettings(settings);
  if (parsed) return parsed;
  return view ? { mode: view.mode, timeControl: view.clock.timeControl } : rules.defaultSettings;
}

export function timeControlLabels(mode: Mode | null, timeControl: TimeControl) {
  const modeLabel = mode === null ? null : modeLabels[mode];
  const main = timeOptionLabel("main", timeControl.mainMs);
  const byoyomi = timeOptionLabel("byoyomi", timeControl.byoyomiMs);
  const mainLabel = timeControl.mainMs === 0 ? `持ち時間${main}` : main;
  const byoyomiLabel = timeControl.byoyomiMs === 0 ? `秒読み${byoyomi}` : byoyomi;
  const heading = `${mainLabel}＋${byoyomiLabel}`;
  const chip =
    timeControl.mainMs > 0 && timeControl.byoyomiMs > 0 ? `${main}＋秒読み${byoyomi}` : heading;
  return {
    subtitle: modeLabel ? `${modeLabel}・${heading}` : heading,
    chips: modeLabel ? [modeLabel, chip] : [chip],
    waitingSubtitle: heading,
  };
}
