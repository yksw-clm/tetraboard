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
  resigned: { label: "投了", message: "投了しました", winCause: "相手の投了で" },
  left: { label: "退出", message: "退出しました", winCause: "相手の退出で" },
  timeout: { label: "時間切れ", message: "時間切れになりました", winCause: "相手の時間切れで" },
  disconnected: { label: "切断", message: "接続が切れました", winCause: "相手の切断で" },
} satisfies Record<ForfeitReason, { label: string; message: string; winCause: string }>;

export function forfeitNotes(
  eliminations: readonly { readonly seat: Seat; readonly reason: ForfeitReason }[] = [],
) {
  return new Map(eliminations.map(({ seat, reason }) => [seat, forfeitCopy[reason].label]));
}

export function winText(cause: string, name: string) {
  return `${cause}、${name}さんの勝ちです。`;
}

export function forfeitWinText(forfeit: ForfeitReason | undefined, name: string) {
  return winText(forfeit ? forfeitCopy[forfeit].winCause : "相手が抜けたため", name);
}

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
