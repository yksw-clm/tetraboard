import type { ForfeitReason, Seat, TimeControl } from "@tetraboard/game-core";
import { modeLabels, type Mode } from "./mode";
import { timeOptionLabel } from "./time-control";

/** 色や方角が決まる前は自席から番号順に並べる。未着席なら席 0 から。 */
export function waitingSeats(count: number, ownSeat: number | null) {
  return Array.from({ length: count }, (_, offset) => ((ownSeat ?? 0) + offset) % count);
}

const cpuNames = { 1: "やさしい", 2: "ふつう", 3: "つよい" };

export function cpuOptions(levels: readonly (keyof typeof cpuNames)[]) {
  return levels.map((level) => ({ level, label: cpuNames[level] }));
}

export const forfeitCopy = {
  resigned: { label: "投了", message: "投了しました" },
  left: { label: "退室", message: "退室しました" },
  timeout: { label: "時間切れ", message: "時間切れになりました" },
  disconnected: { label: "切断", message: "接続が切れました" },
} satisfies Record<ForfeitReason, { label: string; message: string }>;

export function forfeitNotes(
  eliminations: readonly { readonly seat: Seat; readonly reason: ForfeitReason }[] = [],
) {
  return new Map(eliminations.map(({ seat, reason }) => [seat, forfeitCopy[reason].label]));
}

export type WaitingSettingKey = "mode" | "time" | "threePlayerAttack";
export type WaitingSetting = { readonly key: WaitingSettingKey; readonly label: string };

type MatchSettings = {
  readonly threePlayerAttackProhibited?: boolean;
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
    readonly threePlayerAttackProhibited?: boolean;
    readonly clock: { timeControl: TimeControl };
  } | null,
): MatchSettings {
  const parsed = rules.parseSettings(settings);
  const resolved =
    parsed ??
    (view ? { mode: view.mode, timeControl: view.clock.timeControl } : rules.defaultSettings);
  return view?.threePlayerAttackProhibited === undefined
    ? resolved
    : { ...resolved, threePlayerAttackProhibited: view.threePlayerAttackProhibited };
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
  const waitingSettings: WaitingSetting[] = [];
  if (modeLabel) waitingSettings.push({ key: "mode", label: modeLabel });
  waitingSettings.push({ key: "time", label: heading });
  return {
    waitingSettings,
    subtitle: modeLabel ? `${modeLabel}・${heading}` : heading,
    chips: modeLabel ? [modeLabel, chip] : [chip],
    waitingSubtitle: heading,
  };
}
